import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  appId: "com.govindbhumkar.commandos",
  appName: "Commandos",
  webDir: "dist",
  backgroundColor: "#101a17",
  android: {
    allowMixedContent: false,
    captureInput: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
