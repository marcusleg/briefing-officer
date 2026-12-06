import Chat from "@/components/chat/chat";
import TopNavigation from "@/components/navigation/top-navigation";
import {
  getServerSpeechLanguages,
  getSpeechModelFor,
} from "@/lib/ai/speechRegistry";
import { getTranscriptionModel } from "@/lib/ai/transcription";
import { auth } from "@/lib/auth";
import { signInPathReturningTo } from "@/lib/safe-callback-url";
import { headers } from "next/headers";
import { redirect } from "next/navigation";

export default async function ChatPage() {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) {
    redirect(signInPathReturningTo("/chat"));
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <TopNavigation page="Chat" />
      <Chat
        // A configured voice for English reads answers aloud; otherwise the
        // browser's own voices do.
        speechEngine={getSpeechModelFor(null) ? "server" : "browser"}
        offerVoiceMode={getTranscriptionModel() !== undefined}
        serverSpeechLanguages={getServerSpeechLanguages()}
      />
    </div>
  );
}
