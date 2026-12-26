import { Animate } from "./sections/animate";
import { Draw } from "./sections/draw";
import { Faq } from "./sections/faq";
import { FinalCta } from "./sections/final-cta";
import { Footer } from "./sections/footer";
import { GetStarted } from "./sections/get-started";
import { Hero } from "./sections/hero";
import { IntoGame } from "./sections/into-game";
import { Nav } from "./sections/nav";
import { WithAgent } from "./sections/with-agent";

export function App() {
  return (
    <>
      <Nav />
      <main>
        <Hero />
        <WithAgent />
        <Draw />
        <Animate />
        <IntoGame />
        <GetStarted />
        <Faq />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
