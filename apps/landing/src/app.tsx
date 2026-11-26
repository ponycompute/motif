import { Faq } from "./sections/faq";
import { Features } from "./sections/features";
import { FinalCta } from "./sections/final-cta";
import { Footer } from "./sections/footer";
import { Hero } from "./sections/hero";
import { HowItWorks } from "./sections/how-it-works";
import { LocalFirst } from "./sections/local-first";
import { Nav } from "./sections/nav";
import { ProductShot } from "./sections/product-shot";

export function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <ProductShot />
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
