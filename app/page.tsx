import { redirect } from "next/navigation";

import { ADMIN_HOME_PATH } from "@/lib/admin-navigation";

export default function Home() {
  redirect(ADMIN_HOME_PATH);
}
