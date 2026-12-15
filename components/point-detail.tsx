"use client";

import { Alert } from "@mantine/core";

import { useAdminI18n } from "@/components/admin-i18n-provider";
import { DetailPageHeading } from "@/components/detail-page-heading";
import { DataState } from "@/components/nfv-controls";
import { PointLedger } from "@/components/point-ledger";
import { userIdentityLabel } from "@/lib/admin-users";
import { useAdminUserDetail } from "@/lib/admin-users-query";
import { UUID_PATH_SEGMENT } from "@/lib/backend-target";
import { requestErrorMessage, type ClientApiError } from "@/lib/client-error";

export function PointDetail({ userId }: { userId: string }) {
  const { locale, t } = useAdminI18n();
  const query = useAdminUserDetail(userId, locale);
  const user = query.data?.data;
  const missing =
    !UUID_PATH_SEGMENT.test(userId) || (query.error as ClientApiError | null)?.status === 404;
  const error = query.accessDenied
    ? t.common.forbidden
    : query.error
      ? requestErrorMessage(query.error, t)
      : query.waitingForConnection
        ? t.users.offline
        : "";

  if (missing && !query.accessDenied) return <DataState kind="empty" title={t.users.empty} />;
  if (query.accessDenied || (!user && error)) {
    return (
      <Alert color="red" role="alert">
        {error}
      </Alert>
    );
  }
  if (!user) return <DataState kind="loading" title={t.users.loading} />;

  return (
    <>
      <DetailPageHeading
        backHref="/points"
        backLabel={t.points.backLabel}
        title={t.points.detailTitle}
        description={userIdentityLabel(user)}
      />
      <PointLedger
        key={user.id}
        userId={user.id}
        userName={user.name}
        onAccessLost={query.retireAccess}
        onBalanceChange={query.applyPointsBalance}
      />
    </>
  );
}
