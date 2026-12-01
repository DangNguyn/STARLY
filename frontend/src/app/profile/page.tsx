"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/* /profile mở thẳng trang cá nhân của chính mình */
export default function MyProfileRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/profile/me");
  }, [router]);
  return null;
}
