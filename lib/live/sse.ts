import { subscribe, type LiveEvent } from "./bus";

/**
 * Risposta Server-Sent Events legata agli eventi di una campagna.
 * `compute` calcola lo stato da inviare; `onEvent` decide se un evento lo
 * rende obsoleto ("send"), se l'accesso è stato revocato ("revoke") o se
 * va ignorato. Eventi ravvicinati producono un solo invio.
 */
export function liveStream<T>(
  request: Request,
  campaignId: string,
  compute: () => Promise<T>,
  onEvent: (e: LiveEvent) => Promise<"send" | "revoke" | "ignore"> | "send" | "revoke" | "ignore",
): Response {
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      let timer: ReturnType<typeof setTimeout> | null = null;
      let sending = false;
      let again = false;

      const write = (chunk: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          closed = true;
        }
      };

      const send = async () => {
        if (sending) {
          again = true;
          return;
        }
        sending = true;
        try {
          do {
            again = false;
            write(`event: state\ndata: ${JSON.stringify(await compute())}\n\n`);
          } while (again && !closed);
        } catch (err) {
          console.error("[live] errore nel calcolo dello stato", err);
        } finally {
          sending = false;
        }
      };

      const schedule = () => {
        if (timer) return;
        timer = setTimeout(() => {
          timer = null;
          void send();
        }, 60);
      };

      const handle = async (e: LiveEvent) => {
        try {
          const what = await onEvent(e);
          if (what === "revoke") {
            write("event: revoked\ndata: {}\n\n");
            cleanup();
          } else if (what === "send") schedule();
        } catch (err) {
          console.error("[live] errore nella gestione di un evento", err);
        }
      };

      const unsubscribe = await subscribe(campaignId, (e) => void handle(e));
      const ping = setInterval(() => write(": ping\n\n"), 20_000);

      cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe();
        clearInterval(ping);
        if (timer) clearTimeout(timer);
        try {
          controller.close();
        } catch {
          // già chiuso
        }
      };
      request.signal.addEventListener("abort", () => cleanup());

      write("retry: 3000\n\n");
      await send();
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
