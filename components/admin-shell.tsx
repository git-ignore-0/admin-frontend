"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { flushSync } from "react-dom";
import {
  ActionIcon,
  Alert,
  AppShell,
  Avatar,
  Box,
  Burger,
  Button,
  Drawer,
  Group,
  Menu,
  NavLink,
  Progress,
  ScrollArea,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
  VisuallyHidden,
} from "@mantine/core";
import { useMediaQuery } from "@mantine/hooks";
import {
  IconLayoutSidebarLeftCollapse,
  IconLayoutSidebarLeftExpand,
  IconLogout,
} from "@tabler/icons-react";
import {
  AdminBreadcrumbProvider,
  useAdminBreadcrumbNavigationKey,
  useAdminBreadcrumbs,
} from "@/components/admin-breadcrumb-context";
import { AdminHeaderContent } from "@/components/admin-header";
import { AdminBrandLogo } from "@/components/admin-brand-logo";
import { Icon } from "@/components/admin-icon";
import { useAdminI18n } from "@/components/admin-i18n-provider";
import { LanguageSwitcher } from "@/components/language-switcher";
import {
  AdminNavigationLink,
  AdminNavigationProvider,
  type AdminNavigate,
} from "@/components/admin-navigation-link";
import { AdminQueryProvider } from "@/components/admin-query-provider";
import { clearAdminNotifications } from "@/components/toast-provider";
import {
  ADMIN_HOME_PATH,
  activeAdminSection,
  adminNavigation,
  type AdminNavigationItem,
  type AdminNavigationSection,
  isActiveAdminRoute,
  resolveAdminBreadcrumbs,
} from "@/lib/admin-navigation";
import { ADMIN_SESSION_CHANGED_EVENT, pageSessionBinding } from "@/lib/client-api";
import { formatVietnamPhone } from "@/lib/phone-number";
import type { AdminSessionUser } from "@/lib/session";
import classes from "./admin-shell.module.css";

type Props = {
  user: Pick<AdminSessionUser, "name" | "email" | "login_phone_number">;
  sessionBinding: string;
  orderRecoveryScope?: string;
  children: React.ReactNode;
};
const SIDEBAR_PREFERENCE_KEY = "nfv-admin-sidebar-collapsed";

function AdminShellHeaderContent({
  items,
  ...controls
}: React.ComponentProps<typeof AdminHeaderContent>) {
  const breadcrumbs = useAdminBreadcrumbs(items);
  const navigationKey = useAdminBreadcrumbNavigationKey();
  return <AdminHeaderContent items={breadcrumbs} navigationKey={navigationKey} {...controls} />;
}

function AdminShellScope({
  pathname,
  navigate,
  children,
}: {
  pathname: string;
  navigate: AdminNavigate;
  children: React.ReactNode;
}) {
  const search = useSearchParams()?.toString();
  return (
    <AdminNavigationProvider value={navigate}>
      <AdminBreadcrumbProvider pathname={pathname} search={search}>
        {children}
      </AdminBreadcrumbProvider>
    </AdminNavigationProvider>
  );
}

function Brand({ compact = false, onNavigate }: { compact?: boolean; onNavigate?: () => void }) {
  return (
    <Box
      component={AdminNavigationLink}
      href={ADMIN_HOME_PATH}
      onNavigate={onNavigate}
      aria-label="NFV Admin"
      style={{ textDecoration: "none", color: "inherit" }}
    >
      <AdminBrandLogo compact={compact} decorative />
    </Box>
  );
}

export function AdminShell({ user, sessionBinding, orderRecoveryScope, children }: Props) {
  const pathname = usePathname();
  const router = useRouter();
  const [navigationPending, startNavigation] = useTransition();
  const navigate = useCallback<AdminNavigate>(
    (href, { replace, scroll }) => {
      startNavigation(() => {
        if (replace) router.replace(href, { scroll });
        else router.push(href, { scroll });
      });
    },
    [router],
  );
  const { t } = useAdminI18n();
  const sections = adminNavigation(t);
  const activeSection = activeAdminSection(pathname, sections);
  const activeItem = activeSection?.items.find((item) => isActiveAdminRoute(pathname, item.href));
  const [collapsed, setCollapsed] = useState(false);
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [sessionChanged, setSessionChanged] = useState(false);
  const mobile = useMediaQuery("(max-width: 47.99em)");
  const mobileTrigger = useRef<HTMLButtonElement>(null);
  const retireQueryScope = useRef<(() => void) | null>(null);
  // Do not mount protected children during a partial navigation from another login.
  const stale =
    sessionChanged ||
    (typeof document !== "undefined" &&
      Boolean(
        document.documentElement.dataset.adminPageSession &&
        document.documentElement.dataset.adminPageSession !== sessionBinding,
      ));

  useEffect(() => {
    const discardProtectedContent = () => {
      clearAdminNotifications();
      setMobileOpen(false);
      setSessionChanged(true);
    };
    if (pageSessionBinding(sessionBinding) !== sessionBinding) {
      retireQueryScope.current?.();
      discardProtectedContent();
    }

    const discardProtectedScope = () => {
      const retire = retireQueryScope.current;
      // Detach observers before clearing the cache so they cannot recreate entries.
      flushSync(discardProtectedContent);
      retire?.();
    };

    const onSessionChanged = (event: Event) => {
      if (event instanceof CustomEvent && event.detail === sessionBinding) {
        discardProtectedScope();
      }
    };
    const onPageHide = (event: PageTransitionEvent) => {
      // Drop the protected DOM before the browser freezes a history snapshot.
      if (event.persisted) discardProtectedScope();
      else retireQueryScope.current?.();
    };
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload();
    };
    window.addEventListener(ADMIN_SESSION_CHANGED_EVENT, onSessionChanged);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener(ADMIN_SESSION_CHANGED_EVENT, onSessionChanged);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [sessionBinding]);
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(SIDEBAR_PREFERENCE_KEY);
      if (saved === "true" || saved === "false") setCollapsed(saved === "true");
    } catch {
      /* In-memory navigation remains available when storage is restricted. */
    }
    setPreferenceLoaded(true);
  }, []);
  useEffect(() => {
    if (!preferenceLoaded) return;
    try {
      window.localStorage.setItem(SIDEBAR_PREFERENCE_KEY, String(collapsed));
    } catch {
      /* Optional preference. */
    }
  }, [collapsed, preferenceLoaded]);
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);
  useEffect(() => {
    if (!mobile) setMobileOpen(false);
  }, [mobile]);

  const userName = user.name.trim();
  const identifier = user.email?.trim() || formatVietnamPhone(user.login_phone_number?.trim());
  const userLabel = userName || identifier || "NFV Admin";
  const initial = (userName || identifier || "A").charAt(0).toUpperCase();
  const sidebarToggleLabel = collapsed ? t.common.expandSidebar : t.common.collapseSidebar;
  const closeMobile = () => {
    setMobileOpen(false);
    mobileTrigger.current?.focus();
  };

  function itemLink(item: AdminNavigationItem, onNavigate?: () => void) {
    const active = item === activeItem;
    return (
      <NavLink
        key={item.href}
        component={AdminNavigationLink}
        href={item.href}
        label={item.label}
        aria-label={item.label}
        active={active}
        aria-current={active ? "page" : undefined}
        leftSection={item.icon ? <Icon name={item.icon} size={16} /> : undefined}
        onNavigate={onNavigate}
        c={active ? "forest.8" : "dimmed"}
        fw={active ? 690 : 520}
      />
    );
  }
  function navigation(compact: boolean, onNavigate?: () => void) {
    return (
      <Stack gap={15} component="nav" aria-label={t.common.navigation} px={10} py={16}>
        {sections.map((section: AdminNavigationSection) =>
          section.key === "dashboard" ? (
            compact ? (
              <Tooltip key={section.key} label={section.label} position="right">
                <ActionIcon
                  component={AdminNavigationLink}
                  href={ADMIN_HOME_PATH}
                  size={40}
                  aria-label={section.label}
                  aria-current={activeSection === section ? "page" : undefined}
                  variant={activeSection === section ? "light" : "subtle"}
                  color={activeSection === section ? "forest" : "gray"}
                >
                  <Icon name={section.icon} />
                </ActionIcon>
              </Tooltip>
            ) : (
              itemLink(section.items[0], onNavigate)
            )
          ) : compact ? (
            <Menu
              key={`${section.key}:${pathname}`}
              position="right-start"
              offset={12}
              shadow="sm"
              withinPortal
              closeOnItemClick
            >
              <Tooltip label={section.label} position="right">
                <Menu.Target>
                  <ActionIcon
                    size={40}
                    variant={section.key === activeSection?.key ? "light" : "subtle"}
                    color={section.key === activeSection?.key ? "forest" : "gray"}
                    aria-label={section.label}
                  >
                    <Icon name={section.icon} />
                  </ActionIcon>
                </Menu.Target>
              </Tooltip>
              <Menu.Dropdown>
                <Menu.Label>{section.label}</Menu.Label>
                {section.items.map((item) => (
                  <Menu.Item
                    key={item.href}
                    component={AdminNavigationLink}
                    href={item.href}
                    aria-current={item === activeItem ? "page" : undefined}
                    color={item === activeItem ? "forest" : undefined}
                    leftSection={item.icon ? <Icon name={item.icon} size={16} /> : undefined}
                  >
                    {item.label}
                  </Menu.Item>
                ))}
              </Menu.Dropdown>
            </Menu>
          ) : (
            <Box key={section.key}>
              <Text
                size="10px"
                c="var(--nfv-subtle-color)"
                fw={730}
                tt="uppercase"
                px={10}
                pt={8}
                mb={6}
                style={{ letterSpacing: "0.095em" }}
              >
                {section.label}
              </Text>
              <Stack gap={2}>{section.items.map((item) => itemLink(item, onNavigate))}</Stack>
            </Box>
          ),
        )}
      </Stack>
    );
  }
  return (
    <AppShell
      data-admin-session={sessionBinding}
      data-admin-order-recovery={orderRecoveryScope}
      data-sidebar={collapsed ? "collapsed" : "expanded"}
      data-active-section={activeSection?.key}
      layout="alt"
      header={{ height: { base: 59, sm: 67 } }}
      navbar={{
        width: collapsed ? 64 : 244,
        breakpoint: "sm",
        collapsed: { mobile: true, desktop: stale },
      }}
      padding={{ base: "md", sm: "lg" }}
      transitionDuration={150}
      classNames={{ main: classes.main }}
    >
      <AdminShellScope key={sessionBinding} pathname={stale ? "" : pathname} navigate={navigate}>
        <AppShell.Header withBorder={stale}>
          {!stale && (
            <AdminShellHeaderContent
              items={resolveAdminBreadcrumbs(pathname, activeItem, t)}
              navigationControl={
                <>
                  <Burger
                    ref={mobileTrigger}
                    hiddenFrom="sm"
                    opened={mobileOpen}
                    onClick={() => setMobileOpen((value) => !value)}
                    aria-label={t.common.openNavigation}
                    aria-expanded={mobileOpen}
                    aria-controls="admin-mobile-navigation"
                    size="sm"
                    w={36}
                    h={36}
                    color="var(--text-muted)"
                  />
                  <Tooltip label={sidebarToggleLabel}>
                    <ActionIcon
                      visibleFrom="sm"
                      aria-label={sidebarToggleLabel}
                      onClick={() => setCollapsed((value) => !value)}
                      size={36}
                      color="gray"
                      c="var(--text-muted)"
                    >
                      {collapsed ? (
                        <IconLayoutSidebarLeftExpand size={20} />
                      ) : (
                        <IconLayoutSidebarLeftCollapse size={20} />
                      )}
                    </ActionIcon>
                  </Tooltip>
                </>
              }
              actions={
                <>
                  <LanguageSwitcher />
                  <Menu position="bottom-end" shadow="sm" withinPortal>
                    <Menu.Target>
                      <UnstyledButton
                        aria-label={t.common.accountMenu}
                        title={userLabel}
                        className={classes.account}
                      >
                        <Avatar color="forest" radius="xl" size={30}>
                          {initial}
                        </Avatar>
                      </UnstyledButton>
                    </Menu.Target>
                    <Menu.Dropdown>
                      <Menu.Label>
                        {userLabel}
                        {identifier && identifier !== userLabel && (
                          <Text size="xs" c="dimmed">
                            {identifier}
                          </Text>
                        )}
                      </Menu.Label>
                      <form action="/api/auth/logout" method="post">
                        <input type="hidden" name="sessionBinding" value={sessionBinding} />
                        <Menu.Item
                          component="button"
                          type="submit"
                          color="red"
                          leftSection={<IconLogout size={16} />}
                        >
                          {t.common.logout}
                        </Menu.Item>
                      </form>
                    </Menu.Dropdown>
                  </Menu>
                </>
              }
            />
          )}
          {!stale && (
            <>
              <VisuallyHidden role="status">
                {navigationPending ? t.common.navigationPending : ""}
              </VisuallyHidden>
              {navigationPending && (
                <Progress.Root
                  aria-hidden
                  style={{
                    position: "absolute",
                    insetInline: 0,
                    insetBlockEnd: 0,
                    pointerEvents: "none",
                    background: "transparent",
                  }}
                  radius={0}
                  size={3}
                >
                  <Progress.Section
                    value={25}
                    withAria={false}
                    className={classes.navigationPulse}
                  />
                </Progress.Root>
              )}
            </>
          )}
        </AppShell.Header>
        {!stale && (
          <>
            <AppShell.Navbar
              aria-hidden={mobile || undefined}
              inert={mobile || undefined}
              className={classes.navbar}
            >
              <AppShell.Section h={67} px={collapsed ? 15 : 17} className={classes.brandSection}>
                <Brand compact={collapsed} />
              </AppShell.Section>
              <AppShell.Section component={ScrollArea} grow scrollbarSize={4}>
                {navigation(collapsed)}
              </AppShell.Section>
            </AppShell.Navbar>
            <Drawer
              opened={mobileOpen && Boolean(mobile)}
              onClose={closeMobile}
              title={<Brand onNavigate={closeMobile} />}
              closeButtonProps={{ "aria-label": t.common.closeNavigation }}
              position="left"
              size={280}
              returnFocus
              trapFocus
              id="admin-mobile-navigation"
              styles={{
                body: {
                  padding: 0,
                  display: "flex",
                  flexDirection: "column",
                  height: "calc(100% - 76px)",
                },
              }}
            >
              <ScrollArea flex={1} scrollbarSize={4}>
                {navigation(false, closeMobile)}
              </ScrollArea>
            </Drawer>
          </>
        )}
        <AppShell.Main>
          {stale ? (
            <Alert color="orange" role="alert">
              <Group gap="sm">
                <Text size="sm">{t.common.sessionChanged}</Text>
                <Button variant="outline" onClick={() => window.location.reload()}>
                  {t.common.reloadPage}
                </Button>
              </Group>
            </Alert>
          ) : (
            <AdminQueryProvider ref={retireQueryScope}>{children}</AdminQueryProvider>
          )}
        </AppShell.Main>
      </AdminShellScope>
    </AppShell>
  );
}
