import { tx } from "@/lib/i18n";
import AuthScreen from "@/components/auth-screen";
import PurchaseGate from "@/components/purchase-gate";

export const metadata = { title: tx("Đăng nhập | StudyPilot") };

export default function LoginPage() {
  return (
    <>
      <AuthScreen initialMode="login" />
      <PurchaseGate />
    </>
  );
}
