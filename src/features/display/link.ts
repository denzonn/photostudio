import { ICE_SERVERS, iceGathered, type DisplayMessage, type DisplayState } from "./channel";

const POLL_MS = 3000;
const THUMB_WIDTH = 640;

interface Peer {
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  channel: RTCDataChannel | null;
  sentPhotos: (string | null)[];
}

/**
 * Operator side of the guest monitor link: answers displays of the same kiosk owner, sends them
 * the live camera track, the session state and downscaled photos. Any number of displays.
 */
export function createDisplayLink(onPeersChange: (count: number) => void) {
  const peers = new Map<string, Peer>();
  const handled = new Set<string>();
  const thumbs = new Map<string, Promise<string>>();
  let stream: MediaStream | null = null;
  let state: DisplayState | null = null;
  let photos: (string | null)[] = [];
  let stopped = false;

  const connectedCount = () =>
    [...peers.values()].filter((peer) => peer.pc.connectionState === "connected").length;
  const notify = () => onPeersChange(connectedCount());

  function send(peer: Peer, message: DisplayMessage) {
    if (peer.channel?.readyState === "open") peer.channel.send(JSON.stringify(message));
  }

  function thumb(dataUrl: string) {
    let pending = thumbs.get(dataUrl);
    if (!pending) {
      pending = downscale(dataUrl);
      thumbs.set(dataUrl, pending);
    }
    return pending;
  }

  async function syncPhotos(peer: Peer) {
    const current = photos;
    const wanted = await Promise.all(current.map((photo) => (photo ? thumb(photo) : null)));
    if (current !== photos) return; // changed meanwhile (retake, next session): that publish syncs the new ones
    wanted.forEach((dataUrl, index) => {
      if (peer.sentPhotos[index] === dataUrl || peer.channel?.readyState !== "open") return;
      peer.sentPhotos[index] = dataUrl;
      send(peer, { type: "photo", index, dataUrl });
    });
  }

  function syncPeer(peer: Peer) {
    if (state) send(peer, { type: "state", state, slotCount: photos.length });
    void syncPhotos(peer);
  }

  function drop(id: string) {
    const peer = peers.get(id);
    if (!peer) return;
    peers.delete(id);
    peer.pc.close();
    notify();
  }

  async function accept(id: string, offer: string) {
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    const peer: Peer = { pc, sender: null, channel: null, sentPhotos: [] };
    peers.set(id, peer);
    pc.ondatachannel = (event) => {
      peer.channel = event.channel;
      event.channel.onopen = () => syncPeer(peer);
    };
    pc.onconnectionstatechange = () => {
      if (["failed", "closed", "disconnected"].includes(pc.connectionState)) drop(id);
      else notify();
    };
    try {
      await pc.setRemoteDescription({ type: "offer", sdp: offer });
      const transceiver = pc.getTransceivers().find((item) => item.receiver.track.kind === "video");
      if (transceiver) {
        transceiver.direction = "sendonly";
        peer.sender = transceiver.sender;
        await peer.sender.replaceTrack(stream?.getVideoTracks()[0] ?? null);
      }
      await pc.setLocalDescription(await pc.createAnswer());
      await iceGathered(pc);
      if (peers.get(id) !== peer) return; // dropped meanwhile: do not answer with a closed connection
      const response = await fetch("/api/display", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, answer: pc.localDescription?.sdp }),
      });
      if (!response.ok) throw new Error("answer rejected");
    } catch {
      drop(id);
      handled.delete(id); // still unanswered on the server: try again on the next poll
    }
  }

  async function poll() {
    if (stopped) return;
    try {
      const response = await fetch("/api/display", { cache: "no-store" });
      if (response.ok) {
        const body: { offers?: { id: string; offer: string }[] } = await response.json();
        if (stopped) return; // left /capture meanwhile: a peer opened now would never be closed
        for (const { id, offer } of body.offers ?? []) {
          if (handled.has(id)) continue;
          handled.add(id);
          void accept(id, offer);
        }
      }
    } catch {
      // Offline for a moment: try again on the next tick.
    }
    if (!stopped) timer = window.setTimeout(poll, POLL_MS);
  }
  let timer = window.setTimeout(poll, 0);

  return {
    /** The operator's camera stream (null while the camera is closed, e.g. on the review screen). */
    setStream(next: MediaStream | null) {
      stream = next;
      const track = next?.getVideoTracks()[0] ?? null;
      for (const peer of peers.values()) void peer.sender?.replaceTrack(track).catch(() => undefined);
    },
    publish(nextState: DisplayState, nextPhotos: (string | null)[]) {
      state = nextState;
      photos = nextPhotos;
      // Keys are full-size photos: keep only the current session's, or a day of sessions fills the memory.
      for (const dataUrl of thumbs.keys()) if (!photos.includes(dataUrl)) thumbs.delete(dataUrl);
      for (const peer of peers.values()) syncPeer(peer);
    },
    stop() {
      stopped = true;
      window.clearTimeout(timer);
      for (const id of [...peers.keys()]) drop(id);
    },
  };
}

export type DisplayLink = ReturnType<typeof createDisplayLink>;

async function downscale(dataUrl: string): Promise<string> {
  const image = new Image();
  image.src = dataUrl;
  await image.decode();
  const ratio = Math.min(1, THUMB_WIDTH / image.width);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(image.width * ratio);
  canvas.height = Math.round(image.height * ratio);
  canvas.getContext("2d")?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL("image/jpeg", 0.75);
}
