import { Alert, Button } from "@mantine/core";
import Link from "next/link";
import { redirect } from "next/navigation";

import { LanguageSwitcher } from "@/components/language-switcher";
import { AdminBrandLogo } from "@/components/admin-brand-logo";
import { adminDictionaries } from "@/lib/admin-i18n";
import { getAdminLocale } from "@/lib/admin-locale";
import { ADMIN_HOME_PATH, isInternalAdminHref } from "@/lib/admin-navigation";
import { readSession } from "@/lib/session";

export async function generateMetadata() {
  const t = adminDictionaries[await getAdminLocale()];
  return { title: t.login.title };
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; returnTo?: string }>;
}) {
  const { error, returnTo } = await searchParams;
  const target =
    typeof returnTo === "string" && isInternalAdminHref(returnTo) ? returnTo : ADMIN_HOME_PATH;
  if (await readSession()) redirect(target);
  const t = adminDictionaries[await getAdminLocale()];
  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-language">
          <LanguageSwitcher />
        </div>
        <AdminBrandLogo />
        <p className="eyebrow">NFV Admin</p>
        <h1>{t.login.title}</h1>
        <p className="lede">{t.login.description}</p>
        {error === "forbidden" && (
          <Alert color="red" role="alert">
            {t.login.forbidden}
          </Alert>
        )}
        {error === "oauth" && (
          <Alert color="red" role="alert">
            {t.login.oauthError}
          </Alert>
        )}
        <div className="auth-action">
          <Button
            component={Link}
            prefetch={false}
            href={
              target === ADMIN_HOME_PATH
                ? "/api/auth/login"
                : `/api/auth/login?returnTo=${encodeURIComponent(target)}`
            }
          >
            {t.login.action}
          </Button>
        </div>
      </section>
    </main>
  );
}
