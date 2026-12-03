import HeroSequence from "./components/HeroSequence";
import Reveal from "./components/Reveal";

// All names, figures and the email address are sample content.
const stats = [
  ["14", "races started in the 2026 season"],
  ["4", "wins, two of them from pole"],
  ["9", "podium finishes"],
  ["3", "pole positions"],
  ["212", "championship points, second overall"],
];



function Photo({ file, alt, w, h, className }: { file: string; alt: string; w: number; h: number; className?: string }) {
  return (
    <figure className={className} data-rise>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/assets/${file}.jpg`} alt={alt} width={w} height={h} loading="lazy" decoding="async" />
    </figure>
  );
}

export default function Home() {
  return (
    <main id="top">
      <HeroSequence />

      <section id="driver" className="sec driver">
        <h2 data-rise>The driver</h2>
        <p className="statement" data-rise>
          Bala Prasath started in rental karts and now races single seaters for BP Racing. Brake late, bring it
          home.
        </p>
        <Photo className="driver-photo" file="go-kart-race-track-geograph-org-uk" w={1920} h={1440} alt="A kart on a winding circuit with red and white kerbs" />
      </section>

      <section id="season" className="sec season">
        <h2 data-rise>The 2026 season</h2>
        <dl>
          {stats.map(([n, text]) => (
            <div key={text} data-rise>
              <dt>{n}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
        <Photo className="season-photo" file="race-tyres-20652571299" w={1920} h={1440} alt="Racks of slick and wet racing tyres in a paddock" />
      </section>

      <Reveal />
    </main>
  );
}
