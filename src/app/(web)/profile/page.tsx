"use client";

import { Nav } from "@/components/ui/Nav";
import { ProfileForm } from "@/components/profile/ProfileForm";
import { useSession } from "@/lib/client/use-session";

export default function ProfilePage() {
  const session = useSession();
  return (
    <>
      <Nav />
      <main className="narrow">
        <h1>Profile</h1>
        {session ? <ProfileForm submitLabel="Save" onSaved={() => undefined} /> : <p className="muted">Loading…</p>}
      </main>
    </>
  );
}
