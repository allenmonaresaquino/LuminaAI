export type FilterType = 'cinematic' | 'aesthetic' | 'retro' | 'ethereal';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL: string;
  createdAt: string;
}

export interface EnhancedImage {
  id?: string;
  userId: string;
  originalUrl?: string;
  enhancedUrl?: string;
  filter: FilterType;
  prompt: string;
  createdAt: string;
}

declare global {
  interface Window {
    aistudio?: {
      hasSelectedApiKey: () => Promise<boolean>;
      openSelectKey: () => Promise<void>;
    };
  }
}
