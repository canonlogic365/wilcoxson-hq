/// <reference types="vite/client" />

interface WilcoxsonConfig {
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

interface Window {
  WILCOXSON_CONFIG?: WilcoxsonConfig;
}
