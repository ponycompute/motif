import { Faq } from "./sections/faq";
import { Features } from "./sections/features";
import { FinalCta } from "./sections/final-cta";
import { Footer } from "./sections/footer";
import { Hero } from "./sections/hero";
import { HowItWorks } from "./sections/how-it-works";
import { LiveEditor } from "./sections/live-editor";
import { LocalFirst } from "./sections/local-first";
import { Nav } from "./sections/nav";

export function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <LiveEditor />
        <HowItWorks />
        <Features />
        <LocalFirst />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
