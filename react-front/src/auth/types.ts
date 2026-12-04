export type CloudUser = {
  id: string;
  email?: string;
  is_anonymous?: boolean;
  created_at?: string;
};

export type CloudSession = {
  user: CloudUser;
  access_token?: string;
};

export type CloudAuthResult = {
  user?: CloudUser | null;
  session?: CloudSession | null;
};

export type CloudStatus = {
  mode: "starting" | "ready" | "local";
  message?: string;
  user?: CloudUser | null;
};

export type CloudApi = {
  ready: Promise<unknown>;
  getStatus: () => CloudStatus;
  getCaptchaSiteKey: () => string;
  signIn: (email: string, password: string, token?: string | null) => Promise<CloudAuthResult>;
  signUp: (email: string, password: string, name: string, token?: string | null) => Promise<CloudAuthResult>;
  signInAsGuest: (token?: string | null) => Promise<CloudAuthResult>;
  signInWithOAuth: (provider: "google" | "discord" | "github" | "gitlab", token?: string | null) => Promise<unknown>;
  resetPassword: (email: string, token?: string | null) => Promise<unknown>;
};

export type TurnstileRenderOptions = {
  sitekey: string;
  theme: "auto" | "light" | "dark";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "error-callback": (errorCode?: string) => void;
};

declare global {
  interface Window {
    WebOSCloud?: CloudApi;
    turnstile?: {
      render: (element: HTMLElement, options: TurnstileRenderOptions) => string | number;
      reset: (id: string | number) => void;
      remove?: (id: string | number) => void;
    };
  }
}
