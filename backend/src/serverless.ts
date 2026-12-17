import { initializeRuntime } from "./runtime.js";

let appPromise: ReturnType<typeof initializeRuntime> | undefined;

export function getServerlessApp() {
  // Concurrent requests share initialization. A failed cold start can be retried.
  return appPromise ??= initializeRuntime({ existingIndexesOnly: true }).catch((error: unknown) => {
    appPromise = undefined;
    console.error("Dear Diary API initialization failed. Check MongoDB access and required indexes.");
    throw error;
  });
}
