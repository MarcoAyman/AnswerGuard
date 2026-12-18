/** A sentence that names SEC, FINRA or IRS, with each one spelled out on hover, focus and for screen readers
 * (spec section 3: no acronym without a gloss). */

import { BODY_GLOSS } from '../copy';

const BODIES = /(SEC|FINRA|IRS)/;

export function Glossed({ text }: { text: string }) {
  return (
    <>
      {text.split(BODIES).map((part, i) =>
        Object.hasOwn(BODY_GLOSS, part) ? (
          <abbr key={i} title={BODY_GLOSS[part as keyof typeof BODY_GLOSS]}>
            {part}
          </abbr>
        ) : (
          part
        ),
      )}
    </>
  );
}
