/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface LaunchParams {
  readonly targetURL?: string | null;
  readonly files?: ReadonlyArray<FileSystemHandle>;
}

interface LaunchQueue {
  setConsumer(consumer: (launchParams: LaunchParams) => void | Promise<void>): void;
}

interface Window {
  readonly launchQueue?: LaunchQueue;
}

