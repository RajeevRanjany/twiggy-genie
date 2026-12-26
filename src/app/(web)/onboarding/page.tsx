"use client";

import { useRouter } from "next/navigation";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { useSession } from "@/lib/client/use-session";

export default function OnboardingPage() {
  const router = useRouter();
  const session = useSession({ requireProfile: false });
  if (!session) return <main className="narrow"><p className="muted">Loading…</p></main>;
  return (
    <main className="narrow">
      <h1>Tell Genie about you</h1>
      <p className="muted">Genie checks every dish against these settings. You can change them any time.</p>
      <ProfileForm submitLabel="Start ordering" onSaved={() => router.replace("/chat")} />
    </main>
  );
}
