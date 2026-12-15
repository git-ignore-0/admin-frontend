"use client";

import {
  Accordion,
  ActionIcon,
  Alert,
  Anchor,
  Button,
  Divider,
  Drawer,
  Flex,
  getDefaultZIndex,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  ThemeIcon,
  Title,
  Tooltip,
} from "@mantine/core";
import { useClipboard, useMediaQuery } from "@mantine/hooks";
import { IconArrowLeft, IconArrowRight, IconCheck, IconCopy } from "@tabler/icons-react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import { AdminBreadcrumbForRoute } from "@/components/admin-breadcrumb-context";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { Icon, type IconName } from "@/components/admin-icon";
import { AdminNavigationLink } from "@/components/admin-navigation-link";
import { useIsAdminQueryScopeCurrent } from "@/components/admin-query-provider";
import { ListState } from "@/components/list-state";
import { DataState, Status } from "@/components/nfv-controls";
import { Pagination } from "@/components/pagination";
import { RecordDetailField, RecordDetailFields } from "@/components/record-detail-fields";
import { recordDetailDrawer } from "@/components/record-detail-drawer";
import { RecoveryAlert } from "@/components/recovery-alert";
import { useToast } from "@/components/toast-provider";
import { UserAccountDialog, type UserAccountDialogAction } from "@/components/user-account-dialog";
import { UserEmail } from "@/components/user-email";
import { UserInternalTextsSection } from "@/components/user-internal-texts";
import { UserShippingAddressSection } from "@/components/user-shipping-address";
import { formatAdminDate, formatAdminDateTime } from "@/lib/admin-date";
import { accountFailure, requireAccountActionResult, userAccountPhone } from "@/lib/admin-users";
import {
  adminUsersListHref,
  useAdminInvitedUsers,
  useAdminUserDetail,
  useAdminUsersMutationAccess,
  useRefreshAdminUsers,
} from "@/lib/admin-users-query";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { api } from "@/lib/client-api";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";
import type { AdminAccountSummary, AdminUserDetail, PaginationMeta } from "@/lib/types";

const drawerZIndex = getDefaultZIndex("modal") - 1;
const longText = { overflowWrap: "anywhere" } as const;

function statusActionFor(user?: AdminUserDetail) {
  return user?.account_actions?.find((action) => action !== "reset-password");
}

export function UserDetail({
  userId,
  intercepted = false,
}: {
  userId: string;
  intercepted?: boolean;
}) {
  return <UserDetailView key={userId.toLowerCase()} userId={userId} intercepted={intercepted} />;
}

function UserDetailView({
  userId: routeUserId,
  intercepted,
}: {
  userId: string;
  intercepted: boolean;
}) {
  const userId = routeUserId.toLowerCase();
  const { locale, t } = useAdminI18n();
  const isScopeCurrent = useIsAdminQueryScopeCurrent();
  const { canMutate, captureMutationAccess } = useAdminUsersMutationAccess();
  const refreshUsers = useRefreshAdminUsers();
  const router = useRouter();
  const params = useSearchParams();
  const backHref = adminUsersListHref(params);
  const breadcrumbs = useMemo(
    () => [{ label: t.common.users, href: backHref }, { label: t.users.detailTitle }],
    [backHref, t.common.users, t.users.detailTitle],
  );
  const mobile = useMediaQuery("(max-width: 47.99em)");
  const drawer = intercepted && !mobile;
  const toast = useToast();
  const copy = t.users.accountActions;
  const headingId = useId();
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const drawerClose = useRef<HTMLButtonElement>(null);
  const dialogTrigger = useRef<HTMLElement | null>(null);
  const pendingSubmission = useRef<symbol | null>(null);
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const [shippingSaving, setShippingSaving] = useState(false);
  const [textsSaving, setTextsSaving] = useState(false);
  const [addressEditing, setAddressEditing] = useState(false);
  const [textsEditing, setTextsEditing] = useState(false);
  const [dialog, setDialog] = useState<{
    action: UserAccountDialogAction;
    accessRevision: number;
  } | null>(null);
  const [focusAction, setFocusAction] = useState<UserAccountDialogAction | null>(null);
  const query = useAdminUserDetail(userId, locale);
  const unavailable =
    !UUID_PATH_SEGMENT.test(userId) || (query.error as ClientApiError | null)?.status === 404;
  const user = unavailable ? undefined : query.data?.data;
  const statusAction = statusActionFor(user);
  const canReset = user?.account_actions?.includes("reset-password") === true;
  const activeDialog =
    canMutate &&
    dialog?.accessRevision === query.accessRevision &&
    ((dialog.action === "suspend" && statusAction === "suspend") ||
      (dialog.action === "reset-password" && canReset))
      ? dialog.action
      : null;
  const readPending = query.isFetching || query.waitingForConnection;
  const readUnavailable = !user || readPending || Boolean(query.error);
  const accountActionInProgress = busy || activeDialog !== null;
  const navigationBlocked = accountActionInProgress || shippingSaving || textsSaving;

  useLayoutEffect(() => {
    return () => {
      pendingSubmission.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    if (!drawer) pageHeading.current?.focus({ preventScroll: !intercepted });
  }, [drawer, intercepted]);

  useLayoutEffect(() => {
    if (dialog && !activeDialog) setDialog(null);
    if (query.accessDenied) {
      pendingSubmission.current = null;
      setBusy(false);
      setActionError("");
      setFocusAction(null);
    }
  }, [activeDialog, dialog, query.accessDenied]);

  function closeDetail() {
    if (!navigationBlocked && !pendingSubmission.current) router.back();
  }

  function handleStateConflict(message: string) {
    setDialog(null);
    setActionError(message);
    return refreshUsers(userId);
  }

  async function reactivate() {
    if (
      pendingSubmission.current ||
      navigationBlocked ||
      readUnavailable ||
      statusActionFor(user) !== "reactivate"
    ) {
      return;
    }
    const isAccessCurrent = captureMutationAccess();
    if (!isAccessCurrent) return;
    const submission = Symbol();
    const isCurrent = () => pendingSubmission.current === submission && isAccessCurrent();
    pendingSubmission.current = submission;
    setBusy(true);
    setActionError("");
    try {
      const result = await api<Pick<AdminAccountSummary, "id" | "status">>(
        `admin/users/${encodeURIComponent(userId)}/reactivate`,
        { method: "POST", headers: { "Accept-Language": locale }, body: "{}" },
        { shouldRedirectToLogin: isCurrent },
      );
      if (!isCurrent()) return;
      requireAccountActionResult(result, "reactivate", userId);
      toast(copy.success);
      await refreshUsers(userId);
    } catch (caught) {
      if (!isCurrent()) return;
      const failure = accountFailure(caught, t, locale);
      if (failure.stateConflict) await handleStateConflict(failure.message);
      else setActionError(failure.message || copy.invalid);
      if (failure.recheckAccess) await refreshUsers(userId);
    } finally {
      if (pendingSubmission.current === submission && isScopeCurrent()) {
        pendingSubmission.current = null;
        setBusy(false);
      }
    }
  }

  function openDialog(action: UserAccountDialogAction, event: MouseEvent<HTMLButtonElement>) {
    if (
      !user?.account_actions?.includes(action) ||
      readUnavailable ||
      navigationBlocked ||
      pendingSubmission.current ||
      !captureMutationAccess()
    ) {
      return;
    }
    dialogTrigger.current = event.currentTarget;
    setActionError("");
    setFocusAction(action);
    setDialog({ action, accessRevision: query.accessRevision });
  }

  const loadError = query.accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";
  function retryRead() {
    void query.refetch({ cancelRefetch: false });
  }

  function refreshDetail() {
    return query.refetch({ cancelRefetch: true });
  }

  function handleProtectedTarget() {
    setActionError(copy.protected);
    refreshDetail();
  }

  const title = user?.name || t.users.detailTitle;
  const buttonsDisabled = !canMutate || readUnavailable || navigationBlocked;
  // Escape and outside clicks are easy to hit by accident and would drop an open draft.
  const keepsDrawerOpen = navigationBlocked || addressEditing || textsEditing;
  const content = (
    <Stack gap="md" aria-busy={query.isFetching || undefined}>
      {unavailable && !query.accessDenied && <DataState kind="empty" title={t.users.empty} />}
      {loadError && (!unavailable || query.accessDenied) && (
        <RecoveryAlert
          message={loadError}
          retryLabel={t.common.retry}
          loading={query.isFetching && !user}
          onRetry={retryRead}
        />
      )}
      {!user && !unavailable && query.isPending && !loadError && (
        <DataState kind="loading" title={t.users.loading} />
      )}
      {user && (
        <>
          {actionError && (
            <Alert color="danger" role="alert">
              {actionError}
            </Alert>
          )}
          <UserDetails
            user={user}
            navigationBlocked={navigationBlocked}
            addressSection={
              <UserShippingAddressSection
                key={
                  user.can_edit_shipping_address === true ? "address-editable" : "address-read-only"
                }
                userId={userId}
                address={user.shipping_address}
                historicalLocation={{
                  address: user.address ?? "",
                  province_code: user.province_code ?? "",
                  ward_code: user.ward_code ?? "",
                }}
                canEdit={user.can_edit_shipping_address === true}
                disabled={!canMutate || readUnavailable || accountActionInProgress}
                refresh={refreshDetail}
                onSavingChange={setShippingSaving}
                onEditingChange={setAddressEditing}
                onAddressSaved={query.applyShippingAddress}
                onProtectedTarget={handleProtectedTarget}
              />
            }
            textsSection={
              <UserInternalTextsSection
                key={user.can_edit_internal_texts === true ? "texts-editable" : "texts-read-only"}
                userId={userId}
                texts={user}
                canEdit={user.can_edit_internal_texts === true}
                disabled={!canMutate || readUnavailable || accountActionInProgress}
                refresh={refreshDetail}
                onSavingChange={setTextsSaving}
                onEditingChange={setTextsEditing}
                onSaved={query.applyInternalTexts}
                onProtectedTarget={handleProtectedTarget}
              />
            }
          />
        </>
      )}
    </Stack>
  );
  // Mantine restarts the Drawer focus trap when the nested dialog closes.
  const focusSuspend = !buttonsDisabled && focusAction === "suspend" && statusAction === "suspend";
  const focusReset = !buttonsDisabled && focusAction === "reset-password" && canReset;
  const actions = (statusAction || canReset) && (
    <Group component="footer" {...recordDetailDrawer.footer} aria-label={copy.title}>
      {statusAction === "suspend" && (
        <Button
          color="danger"
          variant="subtle"
          data-autofocus={focusSuspend || undefined}
          disabled={buttonsDisabled}
          onClick={(event) => openDialog("suspend", event)}
        >
          {copy.suspend}
        </Button>
      )}
      {(canReset || (statusAction && statusAction !== "suspend")) && (
        <Group gap="xs" justify="flex-end" ms="auto" maw="100%">
          {canReset && (
            <Button
              variant="default"
              data-autofocus={focusReset || undefined}
              disabled={buttonsDisabled}
              onClick={(event) => openDialog("reset-password", event)}
            >
              {copy["reset-password"]}
            </Button>
          )}
          {statusAction && statusAction !== "suspend" && (
            <Button
              variant="filled"
              loading={busy}
              disabled={buttonsDisabled}
              onClick={() => void reactivate()}
            >
              {copy[statusAction]}
            </Button>
          )}
        </Group>
      )}
    </Group>
  );

  return (
    <>
      <AdminBreadcrumbForRoute
        pathname={`/users/${encodeURIComponent(routeUserId)}`}
        search={params.toString()}
        items={breadcrumbs}
      />
      {drawer ? (
        <Drawer.Root
          {...recordDetailDrawer.root}
          opened
          onClose={closeDetail}
          zIndex={drawerZIndex}
          returnFocus={false}
          trapFocus={!activeDialog}
          closeOnEscape={!keepsDrawerOpen}
          closeOnClickOutside={!keepsDrawerOpen}
        >
          <Drawer.Overlay />
          <Drawer.Content
            inert={activeDialog !== null || undefined}
            aria-hidden={activeDialog ? true : undefined}
          >
            <Drawer.Header>
              <UserDetailIdentity title={<Drawer.Title>{title}</Drawer.Title>} user={user} />
              <Drawer.CloseButton
                {...recordDetailDrawer.closeButton}
                aria-label={t.common.close}
                ref={drawerClose}
                data-autofocus={(!focusSuspend && !focusReset) || undefined}
                disabled={navigationBlocked}
              />
            </Drawer.Header>
            <Drawer.Body>{content}</Drawer.Body>
            {actions}
          </Drawer.Content>
        </Drawer.Root>
      ) : (
        <Stack
          component="article"
          gap="md"
          bg="var(--background)"
          inert={activeDialog !== null || undefined}
          aria-labelledby={headingId}
        >
          <Anchor
            component={AdminNavigationLink}
            href={backHref}
            size="sm"
            w="fit-content"
            aria-disabled={navigationBlocked || undefined}
            onClick={(event) => {
              if (navigationBlocked || pendingSubmission.current) event.preventDefault();
            }}
            onNavigate={(event) => {
              if (intercepted || navigationBlocked || pendingSubmission.current) {
                event.preventDefault();
                if (intercepted) closeDetail();
              }
            }}
          >
            <Group component="span" gap={6}>
              <IconArrowLeft size={16} aria-hidden />
              <span>{t.users.backLabel}</span>
            </Group>
          </Anchor>
          <UserDetailIdentity
            title={
              <Title
                order={1}
                size="lg"
                fw={600}
                id={headingId}
                ref={pageHeading}
                tabIndex={-1}
                style={longText}
              >
                {title}
              </Title>
            }
            user={user}
          />
          {content}
          {actions}
        </Stack>
      )}
      {activeDialog && (
        <UserAccountDialog
          action={activeDialog}
          userId={userId}
          confirmDisabled={!canMutate || readUnavailable}
          returnFocusRef={dialogTrigger}
          fallbackFocusRef={drawer ? drawerClose : pageHeading}
          onCancel={() => setDialog(null)}
          onStateConflict={(message) => void handleStateConflict(message)}
          onSuccess={() => {
            setDialog(null);
            void refreshUsers(userId);
          }}
        />
      )}
    </>
  );
}

function UserStatus({ status }: { status: string }) {
  const { t } = useAdminI18n();
  const label = Object.hasOwn(t.users.statuses, status)
    ? t.users.statuses[status as keyof typeof t.users.statuses]
    : status;
  return <Status domain="user" status={status} label={label} />;
}

function UserDetailIdentity({ title, user }: { title: ReactNode; user?: AdminUserDetail }) {
  const { t } = useAdminI18n();
  return (
    <Stack {...recordDetailDrawer.identity}>
      <Group align="baseline" gap="xs">
        {title}
        {user && <UserStatus status={user.status} />}
      </Group>
      {user && (
        <>
          <Group align="baseline" gap="xs">
            <Text {...recordDetailDrawer.metadata}>{userAccountPhone(user) || "—"}</Text>
            <UserEmail user={user} />
            {user.email && !user.email_verified && (
              <Text {...recordDetailDrawer.metadata}>{t.users.emailUnverified}</Text>
            )}
          </Group>
          <Text {...recordDetailDrawer.metadata}>
            {t.users.created} · {formatAdminDateTime(user.date_joined)}
          </Text>
        </>
      )}
    </Stack>
  );
}

function UserDetailSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Paper component="section" p="md">
      <Stack gap="sm">
        <Title order={2} size="md" fw={600}>
          {title}
        </Title>
        {children}
      </Stack>
    </Paper>
  );
}

function UserSummaryContent({
  icon,
  title,
  value,
  description,
  children,
}: {
  icon: IconName;
  title: string;
  value: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <Stack gap={4} h="100%" align="flex-start">
      <Group gap="xs" wrap="nowrap">
        <Icon name={icon} size={16} />
        <Title order={2} size="md" fw={600}>
          {title}
        </Title>
      </Group>
      <Text size="md" fw={600} style={longText}>
        {value}
      </Text>
      {description && (
        <Text size="sm" c="dimmed" style={longText}>
          {description}
        </Text>
      )}
      {children}
    </Stack>
  );
}

function UserSummaryLink({
  href,
  label,
  disabled,
  ...summary
}: Omit<ComponentProps<typeof UserSummaryContent>, "children"> & {
  href: string;
  label: string;
  disabled: boolean;
}) {
  function guardNavigation(event: MouseEvent<HTMLAnchorElement>) {
    if (disabled) event.preventDefault();
  }

  return (
    <Paper
      component={AdminNavigationLink}
      href={href}
      aria-label={label}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : undefined}
      onClick={guardNavigation}
      onAuxClick={guardNavigation}
      className="mantine-focus-auto"
      withBorder
      p="sm"
    >
      <UserSummaryContent {...summary}>
        <Group justify="flex-end" w="100%" mt="auto" c="dimmed" aria-hidden="true">
          <IconArrowRight size={16} stroke={1.7} />
        </Group>
      </UserSummaryContent>
    </Paper>
  );
}

function UserDetails({
  user,
  navigationBlocked,
  addressSection,
  textsSection,
}: {
  user: AdminUserDetail;
  navigationBlocked: boolean;
  addressSection: ReactNode;
  textsSection: ReactNode;
}) {
  const { locale, t } = useAdminI18n();
  const csa = user.csa_summary;
  const numbers = new Intl.NumberFormat(locale);
  const csaStatus = csa
    ? csa.status === "active"
      ? t.users.csaParticipating
      : t.memberships.statuses[csa.status]
    : t.users.csaNotJoined;

  return (
    <>
      <SimpleGrid type="container" cols={{ base: 1, "28rem": 3 }} spacing="sm">
        <UserSummaryLink
          href={`/store-orders?user_id=${encodeURIComponent(user.id)}`}
          label={t.users.orders}
          disabled={navigationBlocked}
          icon="orders"
          title={t.users.orders}
          value={numbers.format(user.store_order_count)}
          description={user.store_order_count === 1 ? t.users.orderUnit : t.users.ordersUnit}
        />
        {user.has_csa_membership ? (
          <UserSummaryLink
            href={`/csa-customers/${encodeURIComponent(user.id)}`}
            label={t.csaCustomers.title}
            disabled={navigationBlocked}
            icon="tracker"
            title={t.common.csa}
            value={csaStatus}
            description={csa?.package_name}
          />
        ) : (
          <Paper component="section" withBorder p="sm">
            <UserSummaryContent icon="tracker" title={t.common.csa} value={csaStatus} />
          </Paper>
        )}
        <UserSummaryLink
          href={`/points/${encodeURIComponent(user.id)}`}
          label={t.common.managePoints}
          disabled={navigationBlocked}
          icon="reward"
          title={t.users.rewardPoints}
          value={numbers.format(user.points_balance)}
          description={user.points_balance === 1 ? t.users.pointUnit : t.users.pointsUnit}
        />
      </SimpleGrid>
      {addressSection}
      {textsSection}
      <UserReferrals key={user.id} user={user} navigationBlocked={navigationBlocked} />
    </>
  );
}

type InviteesNavigation = {
  page: number;
  previous?: { meta: PaginationMeta; accessRevision: number };
};

function UserReferrals({
  user,
  navigationBlocked,
}: {
  user: AdminUserDetail;
  navigationBlocked: boolean;
}) {
  const { locale, t } = useAdminI18n();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [navigation, setNavigation] = useState<InviteesNavigation>({ page: 1 });
  const clipboard = useClipboard({ timeout: 1_000 });
  const helperId = useId();
  const count = new Intl.NumberFormat(locale).format(user.invited_count);
  const label = `${t.users.invited} (${count})`;
  const referred = user.source === "referred";
  const copyLabel = clipboard.copied ? t.users.referralCodeCopied : t.users.copyReferralCode;

  return (
    <UserDetailSection title={t.users.referralDetails}>
      <RecordDetailFields>
        <RecordDetailField label={t.users.referralCode}>
          {user.referral_code && (
            <Stack gap={4}>
              <Group gap="xs">
                <Text component="code" size="md" fw={600} style={longText}>
                  {user.referral_code}
                </Text>
                <Tooltip label={copyLabel} events={{ hover: true, focus: true, touch: false }}>
                  <ActionIcon
                    type="button"
                    size="input-xs"
                    aria-label={copyLabel}
                    onClick={() => {
                      clipboard.reset();
                      clipboard.copy(user.referral_code);
                    }}
                  >
                    {clipboard.copied ? (
                      <IconCheck size={16} aria-hidden />
                    ) : (
                      <IconCopy size={16} aria-hidden />
                    )}
                  </ActionIcon>
                </Tooltip>
              </Group>
              {clipboard.error && !clipboard.copied && (
                <Text size="sm" c="danger" role="alert">
                  {t.users.referralCodeCopyFailed}
                </Text>
              )}
            </Stack>
          )}
        </RecordDetailField>
        <RecordDetailField label={referred ? t.users.referrer : t.users.source}>
          {referred ? user.referrer?.name.trim() : t.users.websiteSignup}
        </RecordDetailField>
      </RecordDetailFields>
      <Divider />
      <Accordion
        order={3}
        value={expanded}
        onChange={setExpanded}
        styles={{
          item: { borderBottom: 0 },
          label: { paddingBlock: "var(--mantine-spacing-xs)" },
          content: { padding: 0, paddingBlockStart: "var(--mantine-spacing-xs)" },
        }}
      >
        <Accordion.Item value="invitees">
          <Accordion.Control aria-label={label} aria-describedby={helperId} px="xs" bdrs="md">
            <Flex component="span" align="center" gap="sm" pe="xs">
              <ThemeIcon component="span" variant="light" color="neutral" size="lg" radius="md">
                <Icon name="users" size={18} />
              </ThemeIcon>
              <Flex component="span" direction="column" miw={0} flex={1}>
                <Text component="span" size="md" fw={600}>
                  {t.users.invited}
                </Text>
                <Text component="span" id={helperId} size="sm" c="dimmed">
                  {expanded ? t.users.hideInvited : t.users.showInvited}
                </Text>
              </Flex>
              <Text component="span" size="md" fw={600}>
                {count}
              </Text>
            </Flex>
          </Accordion.Control>
          <Accordion.Panel>
            {expanded && (
              <InvitedUsersPage
                userId={user.id}
                navigation={navigation}
                label={label}
                navigationBlocked={navigationBlocked}
                onNavigate={setNavigation}
              />
            )}
          </Accordion.Panel>
        </Accordion.Item>
      </Accordion>
    </UserDetailSection>
  );
}

function InvitedUsersPage({
  userId,
  navigation: { page, previous },
  label,
  navigationBlocked,
  onNavigate,
}: {
  userId: string;
  navigation: InviteesNavigation;
  label: string;
  navigationBlocked: boolean;
  onNavigate: (navigation: InviteesNavigation) => void;
}) {
  const { t } = useAdminI18n();
  const query = useAdminInvitedUsers(userId, page);
  const list = useRef<HTMLDivElement>(null);
  const { accessRevision, accessDenied } = query;
  const { data: invitees, meta } = query.data ?? {};
  const lastPage = meta ? Math.max(1, Math.ceil(meta.total / meta.page_size)) : page;
  const lastAuthorizedMeta =
    previous && previous.accessRevision === accessRevision ? previous.meta : undefined;
  const pager = accessDenied ? undefined : (meta ?? lastAuthorizedMeta);

  useEffect(() => {
    if (meta && page > lastPage) {
      onNavigate({ page: lastPage, previous: { meta, accessRevision } });
    }
  }, [accessRevision, lastPage, meta, onNavigate, page]);
  const error = query.accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";
  const loading = query.isFetching || ((query.isPending || page > lastPage) && !error);

  function preserveFocus() {
    if (list.current?.contains(document.activeElement)) {
      list.current.focus({ preventScroll: true });
    }
  }

  return (
    <Stack ref={list} role="group" aria-label={label} tabIndex={-1} miw={0} gap="xs">
      {invitees && invitees.length > 0 && (
        <Table.ScrollContainer
          type="native"
          minWidth={400}
          role="group"
          aria-label={label}
          tabIndex={0}
          style={{ outlineOffset: -2 }}
        >
          <Table
            aria-label={label}
            withRowBorders
            highlightOnHover={false}
            horizontalSpacing="xs"
            verticalSpacing="xs"
            layout="fixed"
            styles={{ th: { backgroundColor: "transparent" } }}
          >
            <Table.Thead>
              <Table.Tr>
                <Table.Th scope="col" w="50%">
                  {t.common.users}
                </Table.Th>
                <Table.Th scope="col">{t.users.shortStatus}</Table.Th>
                <Table.Th scope="col">{t.users.invitedAt}</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {invitees.map((invitee) => (
                <Table.Tr key={invitee.id}>
                  <Table.Td>
                    <Stack gap={0} style={longText}>
                      <Text size="md" fw={600}>
                        {invitee.name}
                      </Text>
                      <Text size="sm" c="dimmed">
                        {invitee.email || t.users.emailMissing}
                      </Text>
                    </Stack>
                  </Table.Td>
                  <Table.Td>
                    <UserStatus status={invitee.status} />
                  </Table.Td>
                  <Table.Td style={{ whiteSpace: "nowrap" }}>
                    <Text component="time" dateTime={invitee.referred_at} size="md">
                      {formatAdminDate(invitee.referred_at)}
                    </Text>
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
        </Table.ScrollContainer>
      )}
      <ListState
        embedded
        hasData={invitees !== undefined}
        isEmpty={invitees?.length === 0}
        loading={loading}
        loadingLabel={t.users.invitedLoading}
        empty={t.users.invitedEmpty}
        error={error}
        onRetry={() => {
          preserveFocus();
          void query.refetch({ cancelRefetch: false });
        }}
        retryLabel={t.common.retry}
      />
      {pager && page <= lastPage && pager.total > pager.page_size && (
        <Pagination
          disabled={navigationBlocked || query.isFetching || query.waitingForConnection}
          page={page}
          total={pager.total}
          pageSize={pager.page_size}
          onPage={(nextPage) => {
            preserveFocus();
            onNavigate({ page: nextPage, previous: { meta: pager, accessRevision } });
          }}
          previousLabel={t.common.previous}
          nextLabel={t.common.next}
          summary={t.common.pagination}
        />
      )}
    </Stack>
  );
}
