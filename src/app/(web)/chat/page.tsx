"use client";

import { ChatView } from "@/components/chat/ChatView";
import { Nav } from "@/components/ui/Nav";
import { useSession } from "@/lib/client/use-session";

export default function ChatPage() {
  const session = useSession();
  return (
    <>
      <Nav />
      <main className="wide">{session ? <ChatView /> : <p className="muted">Loading…</p>}</main>
    </>
  );
}
