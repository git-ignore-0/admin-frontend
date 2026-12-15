"use client";

import { DataState, FormField, FormInput, FormTextarea, Section } from "@/components/nfv-controls";

import { Alert, Button, Checkbox, Group, SimpleGrid, Stack } from "@mantine/core";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { AdminImagePicker } from "@/components/admin-image-picker";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { useAdminRecordScope } from "@/components/admin-query-provider";
import { useToast } from "@/components/toast-provider";
import { requireResponseEntity } from "@/lib/api-response";
import { api } from "@/lib/client-api";
import { isProtectedDataError, requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { mediaUrlForWidth } from "@/lib/media";
import { isSupportedImageFile } from "@/lib/image-validation";
import {
  numericInputErrorMessage,
  parsePositiveInteger,
  sanitizeIntegerInput,
} from "@/lib/numeric-input";
import type { Locale, MediaAsset, Reward } from "@/lib/types";
import { requireReward } from "@/lib/rewards";
import { rewardHref } from "@/lib/reward-navigation";

type TranslationForm = { name: string; shortDescription: string };
type TranslationState = Record<Locale, TranslationForm>;

const emptyTranslations: TranslationState = {
  vi: { name: "", shortDescription: "" },
  en: { name: "", shortDescription: "" },
};

function translationsFromReward(reward: Reward): TranslationState {
  const byLocale = new Map(
    reward.translations.map((translation) => [translation.locale, translation]),
  );
  return {
    vi: {
      name: byLocale.get("vi")?.name ?? "",
      shortDescription: byLocale.get("vi")?.short_description ?? "",
    },
    en: {
      name: byLocale.get("en")?.name ?? "",
      shortDescription: byLocale.get("en")?.short_description ?? "",
    },
  };
}

export function RewardEditor({ rewardId }: { rewardId?: string }) {
  const { t } = useAdminI18n();
  const params = useSearchParams();
  const listHref = rewardHref(params);
  const breadcrumbs = useMemo(
    () => [
      { label: t.common.rewards, href: listHref },
      { label: rewardId ? t.rewards.editTitle : t.rewards.newTitle },
    ],
    [listHref, rewardId, t],
  );
  return (
    <>
      <AdminBreadcrumbForRoute
        pathname={rewardId ? `/rewards/${rewardId}` : "/rewards/new"}
        search={params.toString()}
        items={breadcrumbs}
      />
      <RewardRecord key={rewardId ?? "new"} rewardId={rewardId} />
    </>
  );
}

function RewardRecord({ rewardId }: { rewardId?: string }) {
  const { t } = useAdminI18n();
  const toast = useToast();
  const router = useRouter();
  const params = useSearchParams();
  const savingRef = useRef(false);
  const scope = useAdminRecordScope(rewardId ?? "new-reward");
  const [loading, setLoading] = useState(Boolean(rewardId));
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState<unknown>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [pointCost, setPointCost] = useState("100");
  const [pointCostError, setPointCostError] = useState("");
  const [isActive, setIsActive] = useState(true);
  const [image, setImage] = useState<MediaAsset | null>(null);
  const [selectedImage, setSelectedImage] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [translations, setTranslations] = useState<TranslationState>(emptyTranslations);

  useEffect(() => {
    if (!rewardId) return;
    const { signal, current } = scope.beginRead();
    setLoading(true);
    setLoadError(null);
    api<Reward>(`admin/rewards/${rewardId}`, { signal })
      .then((row) => {
        if (!current()) return;
        const reward = requireReward(row, rewardId);
        setPointCost(String(reward.point_cost));
        setIsActive(reward.is_active);
        setImage(reward.image);
        setSelectedImage(null);
        setTranslations(translationsFromReward(reward));
      })
      .catch((caught) => {
        if (!current()) return;
        if (isProtectedDataError(caught) || (caught as ClientApiError | null)?.status === 404) {
          scope.retire();
          setPointCost("");
          setImage(null);
          setSelectedImage(null);
          setTranslations(emptyTranslations);
          setLoading(false);
        }
        setLoadError(() => caught);
      })
      .finally(() => {
        if (current()) setLoading(false);
      });
  }, [loadAttempt, rewardId, scope]);

  useEffect(() => {
    if (!selectedImage || typeof URL.createObjectURL !== "function") {
      setPreviewUrl("");
      return;
    }
    const nextPreviewUrl = URL.createObjectURL(selectedImage);
    setPreviewUrl(nextPreviewUrl);
    return () => URL.revokeObjectURL(nextPreviewUrl);
  }, [selectedImage]);

  function updateTranslation(locale: Locale, field: keyof TranslationForm, value: string) {
    setTranslations((current) => ({
      ...current,
      [locale]: { ...current[locale], [field]: value },
    }));
  }

  function selectImage(file: File | undefined) {
    if (!file) return;
    if (!isSupportedImageFile(file)) {
      setError(t.rewards.imageTypeError);
      return;
    }
    setError("");
    setSelectedImage(file);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    const current = scope.capture();
    if (!current() || loadError || loading || savingRef.current || uploading) return;
    setError("");
    const parsedPointCost = parsePositiveInteger(pointCost);
    if (parsedPointCost.error) {
      setPointCostError(numericInputErrorMessage(parsedPointCost.error, t.common.numericInput));
      return;
    }
    setPointCostError("");
    if (!translations.vi.name.trim() || !translations.en.name.trim()) {
      setError(t.rewards.namesRequired);
      return;
    }
    if (!image && !selectedImage) {
      setError(t.rewards.imageRequired);
      return;
    }

    savingRef.current = true;
    setSaving(true);
    let keepLockedForNavigation = false;
    try {
      let savedImage = image;
      if (selectedImage) {
        setUploading(true);
        const body = new FormData();
        body.append("image", selectedImage);
        savedImage = await api<MediaAsset>("admin/rewards/media", { method: "POST", body });
        if (!current()) return;
        requireResponseEntity(savedImage);
        setImage(savedImage);
        setSelectedImage(null);
        setUploading(false);
      }
      if (!savedImage) throw new Error("reward_image_missing");
      const payload = {
        point_cost: parsedPointCost.value,
        image_id: savedImage.id,
        is_active: isActive,
        translations: (["vi", "en"] as const).map((locale) => ({
          locale,
          name: translations[locale].name.trim(),
          short_description: translations[locale].shortDescription.trim(),
        })),
      };
      const reward = await api<Reward>(rewardId ? `admin/rewards/${rewardId}` : "admin/rewards", {
        method: rewardId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      if (!current()) return;
      requireReward(reward, rewardId);
      toast(rewardId ? t.rewards.updated : t.rewards.created);
      if (!rewardId) {
        router.replace(rewardHref(params, reward.id));
        keepLockedForNavigation = true;
      } else {
        setPointCost(String(reward.point_cost));
        setIsActive(reward.is_active);
        setImage(reward.image);
        setTranslations(translationsFromReward(reward));
      }
    } catch (caught) {
      if (!current()) return;
      if (isProtectedDataError(caught) || (caught as ClientApiError | null)?.status === 404) {
        scope.retire();
        setLoading(false);
        setUploading(false);
        savingRef.current = false;
        setSaving(false);
        setPointCost("");
        setImage(null);
        setSelectedImage(null);
        setTranslations(emptyTranslations);
        setLoadError(() => caught);
        return;
      }
      setError(requestErrorMessage(caught, t));
    } finally {
      if (current()) setUploading(false);
      if (current() && !keepLockedForNavigation) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }

  if (loading) return <DataState kind="loading" title={t.rewards.loadingDetail} />;
  if (loadError)
    return (
      <RecoveryAlert
        message={requestErrorMessage(loadError, t)}
        retryLabel={t.common.retry}
        onRetry={() => setLoadAttempt((value) => value + 1)}
      />
    );
  const imageSrc = previewUrl || (image ? mediaUrlForWidth(image, 480) : "");

  return (
    <form noValidate onSubmit={submit}>
      <Stack gap="md" miw={0}>
        {error && (
          <Alert color="danger" role="alert">
            {error}
          </Alert>
        )}
        <Section title={t.rewards.basics}>
          <Stack gap="md">
            <AdminImagePicker
              items={
                imageSrc
                  ? [
                      {
                        id: image?.id ?? "selected-image",
                        src: imageSrc,
                        alt: translations.vi.name || t.rewards.imageAlt,
                      },
                    ]
                  : []
              }
              maxItems={1}
              labels={{
                choose: t.rewards.chooseImage,
                replace: t.storeCatalog.replaceImage,
                remove: t.storeCatalog.removeImage,
                uploading: uploading ? t.rewards.uploading : undefined,
              }}
              fileName={selectedImage?.name}
              busy={saving || uploading}
              onChooseFiles={(files) => selectImage(files[0])}
            />
            <FormField
              label={`${t.rewards.pointCost} *`}
              error={pointCostError}
              hint={t.rewards.basicsHelp}
            >
              <FormInput
                disabled={saving}
                inputMode="numeric"
                onChange={(event) => {
                  setPointCost(sanitizeIntegerInput(event.target.value));
                  setPointCostError("");
                }}
                required
                type="text"
                value={pointCost}
              />
            </FormField>
            <Checkbox
              checked={isActive}
              disabled={saving}
              onChange={(event) => setIsActive(event.target.checked)}
              label={t.rewards.activeHelp}
            />
          </Stack>
        </Section>
        <SimpleGrid
          component="section"
          aria-label={t.rewards.translations}
          cols={{ base: 1, md: 2 }}
          spacing="md"
        >
          {(["vi", "en"] as const).map((locale) => (
            <Section key={locale} title={locale === "vi" ? t.common.vietnamese : t.common.english}>
              <Stack gap="md">
                <FormField label={`${t.rewards.name} *`}>
                  <FormInput
                    disabled={saving}
                    maxLength={240}
                    onChange={(event) => updateTranslation(locale, "name", event.target.value)}
                    required
                    value={translations[locale].name}
                  />
                </FormField>
                <FormField label={t.rewards.shortDescription}>
                  <FormTextarea
                    disabled={saving}
                    maxLength={800}
                    onChange={(event) =>
                      updateTranslation(locale, "shortDescription", event.target.value)
                    }
                    value={translations[locale].shortDescription}
                  />
                </FormField>
              </Stack>
            </Section>
          ))}
        </SimpleGrid>
        <Group justify="flex-end" gap="sm">
          <Button
            component={AdminNavigationLink}
            aria-disabled={saving || uploading}
            variant="default"
            href={rewardHref(params)}
            onClick={(event) => {
              if (saving || uploading) event.preventDefault();
            }}
          >
            {t.rewards.cancel}
          </Button>
          <Button disabled={saving || uploading} loading={saving || uploading} type="submit">
            {saving ? t.rewards.saving : t.rewards.save}
          </Button>
        </Group>
      </Stack>
    </form>
  );
}
