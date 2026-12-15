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
  signIn: (email: string, password: string) => Promise<CloudAuthResult>;
  signUp: (email: string, password: string, name: string) => Promise<CloudAuthResult>;
  signInAsGuest: () => Promise<CloudAuthResult>;
  signInWithOAuth: (provider: "google" | "discord" | "github" | "gitlab") => Promise<unknown>;
  resetPassword: (email: string) => Promise<unknown>;
};

declare global {
  interface Window {
    WebOSCloud?: CloudApi;
  }
}
