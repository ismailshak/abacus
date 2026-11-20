/// <reference types="svelte" />
/// <reference types="vite/client" />

interface Window {
  /** Set in the desktop app: open the Big Picture's needs-attention drawer (src-tauri calls it on a notification click). */
  __abacusShowAttention?: () => void;
}
