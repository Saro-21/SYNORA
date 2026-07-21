import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],

  build: {
    // Raise the chunk size warning threshold to 1000 kB
    chunkSizeWarningLimit: 1000,

    rollupOptions: {
      output: {
        // Split large vendor libraries into separate cacheable chunks
        manualChunks: {
          // React core
          'vendor-react': ['react', 'react-dom'],

          // Leaflet map
          'vendor-leaflet': ['leaflet', 'react-leaflet'],

          // Chart.js
          'vendor-charts': ['chart.js', 'react-chartjs-2'],

          // Supabase
          'vendor-supabase': ['@supabase/supabase-js'],
        },
      },
    },
  },
});
