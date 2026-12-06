import { useEffect, useState } from 'react';
import astronaut from '../assets/astronaut.png';

// The astronaut "says" an inspirational quote in a pixel speech bubble. A new quote is typed
// out every five minutes, and the astronaut hops while it types.
const QUOTE_INTERVAL_MS = 5 * 60 * 1000;
const TYPE_DELAY_MS = 40;

const QUOTES = [
  { text: 'Remember to look up at the stars and not down at your feet.', author: 'Stephen Hawking' },
  { text: 'The important thing is not to stop questioning.', author: 'Albert Einstein' },
  {
    text: 'Education is the most powerful weapon which you can use to change the world.',
    author: 'Nelson Mandela',
  },
  { text: 'Success is the sum of small efforts, repeated day in and day out.', author: 'Robert Collier' },
  {
    text: 'Imagination will often carry us to worlds that never were. But without it we go nowhere.',
    author: 'Carl Sagan',
  },
  {
    text: 'The more that you read, the more things you will know. The more that you learn, the more places you’ll go.',
    author: 'Dr. Seuss',
  },
  { text: 'That’s one small step for man, one giant leap for mankind.', author: 'Neil Armstrong' },
  {
    text: 'We choose to go to the Moon not because it is easy, but because it is hard.',
    author: 'John F. Kennedy',
  },
];

function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

export default function AstronautQuotes() {
  const [index, setIndex] = useState(() => Math.floor(Math.random() * QUOTES.length));
  const [typed, setTyped] = useState(0);
  const quote = QUOTES[index];

  useEffect(() => {
    const timer = setInterval(() => setIndex((current) => (current + 1) % QUOTES.length), QUOTE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, []);

  // Type the current quote one character at a time (all at once if motion is reduced).
  useEffect(() => {
    const length = QUOTES[index].text.length;
    if (prefersReducedMotion()) {
      setTyped(length);
      return undefined;
    }
    setTyped(0);
    const timer = setInterval(() => {
      setTyped((count) => {
        if (count + 1 >= length) clearInterval(timer);
        return Math.min(count + 1, length);
      });
    }, TYPE_DELAY_MS);
    return () => clearInterval(timer);
  }, [index]);

  const typing = typed < quote.text.length;

  return (
    <section className="ai-promo astronaut-quotes" aria-label="Inspiration">
      <img
        className={typing ? 'astronaut-quotes-pilot is-typing' : 'astronaut-quotes-pilot'}
        src={astronaut}
        alt=""
        width="485"
        height="251"
      />
      <figure className="pixel-bubble">
        {/* Screen readers get the whole quote at once instead of letter by letter. */}
        <blockquote className="visually-hidden">
          <p>{quote.text}</p>
          <footer>{quote.author}</footer>
        </blockquote>
        <div className="pixel-bubble-text" aria-hidden="true">
          {/* The invisible full quote holds the bubble's size so it doesn't grow while typing. */}
          <span className="pixel-bubble-sizer">“{quote.text}”</span>
          <span className="pixel-bubble-typed">
            “{quote.text.slice(0, typed)}
            {typing ? <span className="pixel-bubble-caret" /> : '”'}
          </span>
        </div>
        <figcaption className={typing ? 'pixel-bubble-author' : 'pixel-bubble-author is-shown'} aria-hidden="true">
          — {quote.author}
        </figcaption>
      </figure>
    </section>
  );
}
