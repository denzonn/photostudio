export type BoothStatus = "connecting" | "ready" | "error";
export type BoothStage = "capture" | "review";
export type UploadStatus = "idle" | "uploading" | "ready" | "error";
export type ArchiveStatus = "idle" | "saving" | "error";

/** A captured photo as a JPEG data URL, or `null` for an empty slot. */
export type Shot = string | null;
