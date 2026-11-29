// Vite bundles CSS, font and image files imported by the UI.
declare module '*.css';
declare module '@fontsource-variable/inter';
declare module '@fontsource-variable/outfit';
declare module '*.svg' {
  const src: string;
  export default src;
}
/* Made by Crumbs + 21kid */
