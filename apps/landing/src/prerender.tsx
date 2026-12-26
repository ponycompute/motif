import { StrictMode } from "react";
import { renderToString } from "react-dom/server";
import { App } from "./app";
import { DOWNLOAD_URL, REPOSITORY_URL, SITE_URL } from "./site";

/** What the page is about, for search engines: the site's name, and the app it offers. */
const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "WebSite",
      name: "Motif",
      url: SITE_URL,
    },
    {
      "@type": "SoftwareApplication",
      name: "Motif",
      description:
        "A pixel art editor for sprites, animation and tilemaps that coding agents can draw in too.",
      url: SITE_URL,
      image: `${SITE_URL}og.png`,
      applicationCategory: "DesignApplication",
      operatingSystem: "macOS, Windows, Linux",
      downloadUrl: DOWNLOAD_URL,
      license: `${REPOSITORY_URL}/blob/main/LICENSE`,
      sameAs: REPOSITORY_URL,
      offers: { "@type": "Offer", price: 0, priceCurrency: "USD" },
    },
  ],
};

/** The page as HTML, for scripts/prerender.ts to put in the built index.html. */
export const renderPage = (): string =>
  renderToString(
    <StrictMode>
      <App />
    </StrictMode>,
  );

export const structuredData = (): string => JSON.stringify(STRUCTURED_DATA);
