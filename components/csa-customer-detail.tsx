"use client";

import {
  Accordion,
  Button,
  Drawer,
  Paper,
  Skeleton,
  Stack,
  Text,
  VisuallyHidden,
  getDefaultZIndex,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useMemo, useRef, useState } from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { CustomerMembershipCard } from "@/components/customer-membership-card";
import { DetailBackLink } from "@/components/detail-back-link";
import { DataState, Section } from "@/components/nfv-controls";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { recordDetailDrawer } from "@/components/record-detail-drawer";
import { RecoveryAlert } from "@/components/recovery-alert";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { useAdminUserDetail, useAdminUserMemberships } from "@/lib/admin-users-query";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import { Pagination } from "@/components/pagination";
import {
  csaCustomerAssignmentHref,
  csaCustomerHref,
  csaCustomerPath,
  readCsaCustomerListContext,
  type CustomerListContext,
} from "@/lib/csa-customers-query";
import {
  USER_INTERNAL_TEXT_FIELDS,
  userAccountPhone,
  userInternalTextLabels,
} from "@/lib/admin-users";
import { useAdministrativeUnitNames } from "@/lib/use-administrative-unit-names";

const drawerZIndex = getDefaultZIndex("modal") - 1;
const longText = { overflowWrap: "anywhere" } as const;
const emptyField = (
  <Text size="sm" c="dimmed">
    —
  </Text>
);

export function CSACustomerDetail({
  userId,
  intercepted = false,
}: {
  userId: string;
  intercepted?: boolean;
}) {
  return <CustomerDetailView key={userId} userId={userId} intercepted={intercepted} />;
}

function CustomerDetailView({ userId, intercepted }: { userId: string; intercepted: boolean }) {
  const { locale, t } = useAdminI18n();
  const copy = t.csaCustomers;
  const internalTextLabels = userInternalTextLabels(t);
  const router = useRouter();
  const params = useSearchParams();
  const listContext = readCsaCustomerListContext(params ?? new URLSearchParams());
  const backHref = csaCustomerHref(listContext);
  const mobile = useMediaQuery("(max-width: 47.99em)");
  const drawer = intercepted && !mobile;
  const headingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const detail = useAdminUserDetail(userId, locale);
  const validId = UUID_PATH_SEGMENT.test(userId);
  const user =
    (detail.error as ClientApiError | null)?.status === 404 ? undefined : detail.data?.data;
  const item = user?.has_csa_membership ? user : undefined;
  const address = item?.shipping_address;
  const location = useAdministrativeUnitNames(
    address?.province_code ?? null,
    address?.ward_code ?? null,
    locale,
  );
  const locality = [
    location.wardName ?? address?.ward_code,
    location.provinceName ?? address?.province_code,
  ]
    .filter(Boolean)
    .join(", ");
  const canAssign =
    item?.status === "active" &&
    !detail.error &&
    !detail.isFetching &&
    !detail.waitingForConnection;
  const error = detail.accessDenied
    ? t.common.forbidden
    : detail.error
      ? requestErrorMessage(detail.error, t)
      : detail.waitingForConnection
        ? t.users.offline
        : "";
  const breadcrumbs = useMemo(
    () => [{ label: copy.title, href: backHref }, { label: item?.name || copy.profile }],
    [backHref, copy.profile, copy.title, item?.name],
  );

  useEffect(() => {
    if (!drawer) headingRef.current?.focus({ preventScroll: !intercepted });
  }, [drawer, intercepted]);
  const title = item?.name || copy.profile;
  const recovery = error && (
    <RecoveryAlert
      message={error}
      retryLabel={t.common.retry}
      onRetry={() => void detail.refetch({ cancelRefetch: false })}
      loading={detail.isFetching}
    />
  );
  const content = item ? (
    <Stack gap="md">
      {recovery}
      <Section compactTitle title={copy.accountInformation}>
        <RecordDetailFields>
          <RecordDetailField label={copy.name}>{item.name}</RecordDetailField>
          <RecordDetailField label={t.users.email}>{item.email || emptyField}</RecordDetailField>
          <RecordDetailField label={copy.phone}>
            {userAccountPhone(item) || emptyField}
          </RecordDetailField>
        </RecordDetailFields>
      </Section>
      <Section
        compactTitle
        title={copy.ongoing}
        actions={
          item.status === "active" && (
            <Button
              component={AdminNavigationLink}
              href={csaCustomerAssignmentHref(listContext, item.id)}
              data-disabled={!canAssign || undefined}
              aria-disabled={!canAssign || undefined}
              onClick={(event) => {
                if (!canAssign) event.preventDefault();
              }}
              onAuxClick={(event) => {
                if (!canAssign) event.preventDefault();
              }}
            >
              {copy.assignAdditional}
            </Button>
          )
        }
      >
        <MembershipGroup userId={item.id} group="ongoing" context={listContext} />
      </Section>
      <Paper withBorder p="md">
        <Accordion
          order={2}
          value={historyOpen ? "history" : null}
          onChange={(value) => setHistoryOpen(value === "history")}
          styles={{
            item: { borderBottom: 0 },
            label: {
              paddingBlock: "var(--mantine-spacing-xs)",
              color: "var(--heading)",
              fontSize: "var(--mantine-font-size-md)",
              fontWeight: 600,
            },
            content: { padding: 0 },
          }}
        >
          <Accordion.Item value="history">
            <Accordion.Control px={0} bdrs="md">
              {copy.membershipHistory}
            </Accordion.Control>
            <Accordion.Panel>
              <MembershipGroup
                userId={item.id}
                group="history"
                context={listContext}
                enabled={historyOpen}
              />
            </Accordion.Panel>
          </Accordion.Item>
        </Accordion>
      </Paper>
      <Section compactTitle title={t.memberships.customerDetails}>
        <RecordDetailFields>
          <RecordDetailField label={t.users.shippingAddress.title}>
            {address ? (
              <Stack gap={4}>
                <Text size="md" style={{ whiteSpace: "pre-wrap" }}>
                  {address.address}
                </Text>
                {locality && (
                  <Text size="sm" c="dimmed">
                    {locality}
                  </Text>
                )}
              </Stack>
            ) : (
              <Text size="sm" c="dimmed">
                {t.users.shippingAddress.empty}
              </Text>
            )}
          </RecordDetailField>
          {USER_INTERNAL_TEXT_FIELDS.map((field) => (
            <RecordDetailField key={field} label={internalTextLabels[field]}>
              {item[field].trim() ? (
                <Text size="md" style={{ whiteSpace: "pre-wrap" }}>
                  {item[field]}
                </Text>
              ) : (
                emptyField
              )}
            </RecordDetailField>
          ))}
        </RecordDetailFields>
      </Section>
    </Stack>
  ) : !validId || (detail.error as ClientApiError | null)?.status === 404 ? (
    <DataState kind="empty" title={copy.invalidRecord} />
  ) : recovery ? (
    recovery
  ) : user ? (
    <DataState kind="empty" title={copy.noHistory} />
  ) : (
    <Paper component="section" p="md" aria-busy="true">
      <VisuallyHidden role="status">{copy.detailLoading}</VisuallyHidden>
      <Stack gap="sm" aria-hidden="true">
        <Skeleton height={18} width="45%" />
        <Skeleton height={40} />
        <Skeleton height={40} />
      </Stack>
    </Paper>
  );

  return (
    <>
      <AdminBreadcrumbForRoute
        pathname={`${csaCustomerPath}/${encodeURIComponent(userId)}`}
        search={params?.toString()}
        items={breadcrumbs}
      />
      {drawer ? (
        <Drawer.Root
          {...recordDetailDrawer.root}
          opened
          onClose={() => router.back()}
          zIndex={drawerZIndex}
          returnFocus={false}
        >
          <Drawer.Overlay />
          <Drawer.Content>
            <Drawer.Header>
              <Drawer.Title style={longText}>{title}</Drawer.Title>
              <Drawer.CloseButton
                {...recordDetailDrawer.closeButton}
                aria-label={t.common.close}
                data-autofocus
              />
            </Drawer.Header>
            <Drawer.Body>{content}</Drawer.Body>
          </Drawer.Content>
        </Drawer.Root>
      ) : (
        <Stack component="article" gap="md" aria-labelledby={headingId}>
          <VisuallyHidden component="h1" id={headingId} ref={headingRef} tabIndex={-1}>
            {title}
          </VisuallyHidden>
          {intercepted && <DetailBackLink href={backHref} label={copy.back} />}
          {content}
        </Stack>
      )}
    </>
  );
}

function MembershipGroup({
  userId,
  group,
  context,
  enabled = true,
}: {
  userId: string;
  group: "ongoing" | "history";
  context: CustomerListContext;
  enabled?: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const [page, setPage] = useState(1);
  const query = useAdminUserMemberships(enabled ? userId : null, locale, group, page, enabled);
  const meta = query.data?.meta;
  useEffect(() => {
    if (!meta) return;
    const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
    if (page > lastPage) setPage(lastPage);
  }, [meta, page]);
  if (!enabled) return null;
  const error = query.accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";
  const pageData = (query.error as ClientApiError | null)?.status === 404 ? undefined : query.data;
  const recovery = error && (
    <RecoveryAlert
      message={error}
      retryLabel={t.common.retry}
      loading={query.isFetching}
      onRetry={() => void query.refetch({ cancelRefetch: false })}
    />
  );
  if (!pageData) {
    return recovery || <DataState kind="loading" title={t.csaCustomers.detailLoading} />;
  }
  return (
    <Stack gap="xs" mt="xs">
      {recovery}
      {pageData.data.length ? (
        pageData.data.map((membership) => (
          <CustomerMembershipCard key={membership.id} item={membership} t={t} context={context} />
        ))
      ) : (
        <DataState
          kind="empty"
          title={group === "ongoing" ? t.csaCustomers.noOngoing : t.csaCustomers.noHistory}
        />
      )}
      {meta && meta.total > meta.page_size && (
        <Pagination
          page={meta.page}
          pageSize={meta.page_size}
          total={meta.total}
          onPage={setPage}
          disabled={query.isFetching}
          previousLabel={t.common.previous}
          nextLabel={t.common.next}
          summary={t.common.pagination}
        />
      )}
    </Stack>
  );
}
