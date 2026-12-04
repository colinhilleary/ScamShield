// Check a Message (End User story 13): read the text out of a screenshot on this device, with tesseract.js.
// The picture never leaves the browser. What it reads goes into the message box, where the person checks it
// before anything is sent, so the server's usual redaction and checks run on it as on typed text.
import { useState } from 'react';

import { MAX_SCAN_TEXT } from '../../shared/datasetLimits.js';

const MAX_IMAGE_MB = 15;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp'];

class ScreenshotError extends Error {}

/**
 * Tidy what tesseract read: a message's lines are wrapped to the screen, so rejoin lines inside a paragraph
 * (keeping blank lines between paragraphs or chat bubbles), which also lets phrases like "gift card" match
 * when the wrap fell between the words.
 */
export function tidyText(text) {
  return text
    .replace(/[ \t]+\n/g, '\n')
    .replace(/([^\n])\n(?!\n)/g, '$1 ')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/ {2,}/g, ' ')
    .trim()
    .slice(0, MAX_SCAN_TEXT);
}

async function readScreenshot(file, onProgress) {
  if (!IMAGE_TYPES.includes(file.type)) {
    throw new ScreenshotError('That file isn’t a picture. Choose a screenshot or photo (PNG or JPG).');
  }
  if (file.size > MAX_IMAGE_MB * 1024 * 1024) {
    throw new ScreenshotError(`That picture is too large. Choose one under ${MAX_IMAGE_MB} MB.`);
  }

  let worker;
  try {
    // Loaded only when someone reads a screenshot, so the page itself stays small. The first time, the browser
    // downloads the reader and its English data (a few MB, from a CDN); after that they come from the cache.
    const { createWorker } = await import('tesseract.js');
    worker = await createWorker('eng', 1, {
      logger: ({ status, progress }) => onProgress(status === 'recognizing text' ? Math.round(progress * 100) : null),
    });
  } catch {
    throw new ScreenshotError('The screenshot reader couldn’t load. Check your internet connection, or type the message in.');
  }
  try {
    const { data } = await worker.recognize(file);
    const text = tidyText(data.text ?? '');
    if (text.length < 3) {
      throw new ScreenshotError('We couldn’t find any words in that picture. Try a clearer screenshot, or type the message in.');
    }
    return text;
  } catch (error) {
    if (error instanceof ScreenshotError) throw error;
    throw new ScreenshotError('We couldn’t read that picture. Try another screenshot, or type the message in.');
  } finally {
    worker.terminate();
  }
}

/**
 * Read screenshots into text. `read(file)` resolves to the text, or to null after setting `error`.
 * While it runs, `reading` is true and `progress` is the percent read (null while the reader is loading).
 */
export function useScreenshotReader() {
  const [reading, setReading] = useState(false);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState('');

  async function read(file) {
    setError('');
    setProgress(null);
    setReading(true);
    try {
      return await readScreenshot(file, setProgress);
    } catch (e) {
      setError(e instanceof ScreenshotError ? e.message : 'We couldn’t read that picture. Try another screenshot, or type the message in.');
      return null;
    } finally {
      setReading(false);
    }
  }

  return { read, reading, progress, error, clearError: () => setError('') };
}
