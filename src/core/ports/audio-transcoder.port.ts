/**
 * Converts an audio file to MP3 (what every browser plays — Safari does not
 * play the Ogg of a WhatsApp voice note). `null` = the converter is not
 * available here (no ffmpeg): the caller keeps the original file.
 */
export interface AudioTranscoder {
  toMp3(input: { body: Buffer; filename: string }): Promise<Buffer | null>;
}
