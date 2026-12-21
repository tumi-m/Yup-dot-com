# Third-party notices

PDF Wizard runs these open-source libraries in the visitor's browser. They are
used unmodified, at the versions pinned in `package-lock.json`. Full licence
texts ship with each package in `node_modules/<name>/`.

| Library | Version | Licence | Source |
| --- | --- | --- | --- |
| Mediabunny (video re-encoding) | 1.65.2 | MPL-2.0 | https://github.com/Vanilagy/mediabunny |
| ffmpeg.wasm core (MP3 conversion) | 0.12.10 | GPL-2.0-or-later | https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10 (FFmpeg: https://ffmpeg.org/download.html) |
| ffmpeg.wasm | 0.12.15 | MIT | https://github.com/ffmpegwasm/ffmpeg.wasm |
| jSquash JPEG (MozJPEG) | 1.6.0 | Apache-2.0; MozJPEG under the IJG and BSD licences | https://github.com/jamsinclair/jSquash, https://github.com/mozilla/mozjpeg |
| fflate | 0.8.3 | MIT | https://github.com/101arrowz/fflate |
| PDF.js | 4.8.69 | Apache-2.0 | https://github.com/mozilla/pdf.js |
| pdf-lib | 1.17.1 | MIT | https://github.com/Hopding/pdf-lib |
| @cantoo/pdf-lib | 2.11.1 | MIT | https://github.com/cantoo-scribe/pdf-lib |
| Tesseract.js and core | 7.0.0 | Apache-2.0 | https://github.com/naptha/tesseract.js |
| JSZip | 3.10.2 | MIT (chosen from MIT or GPL-3.0) | https://github.com/Stuk/jszip |
| docx | 9.15.2 | MIT | https://github.com/dolanmiu/docx |
| Motion | 14.14.0 | MIT | https://github.com/motiondivision/motion |
| marked (Markdown to PDF) | 18.1.2 | MIT | https://github.com/markedjs/marked |
| fontkit, pdf-lib build (Text and Markdown to PDF) | 1.1.1 | MIT | https://github.com/Hopding/fontkit |
| UTIF.js, as utif2 (TIFF to PDF) | 4.1.0 | MIT | https://github.com/photopea/UTIF.js |
| pako (used by fontkit and UTIF.js) | 1.0.11 | MIT and Zlib | https://github.com/nodeca/pako |
| jsdiff, as diff (Compare PDFs) | 9.0.0 | BSD-3-Clause | https://github.com/kpdecker/jsdiff |
| uqr (QR code on Scan to PDF, after Project Nayuki's QR generator) | 0.1.3 | MIT | https://github.com/unjs/uqr |

## Fonts

Text and Markdown to PDF and Translate PDF embed Noto Sans and Noto Sans
Mono (Copyright 2022 The Noto Project Authors,
https://github.com/notofonts/latin-greek-cyrillic, and for Devanagari
https://github.com/notofonts/devanagari), licensed under the SIL Open Font
License 1.1, from the @fontsource packages at version 5.3.0. The font files are served from `/vendor/noto-sans/` and
`/vendor/noto-sans-mono/` with the licence beside them (`LICENSE.txt`), and
only the letters a document uses are embedded in its PDF.

PDF to PDF/A embeds Arimo, Tinos and Cousine (Copyright 2020 The Arimo
Project Authors, https://github.com/googlefonts/arimo; Copyright 2026 The
Tinos Project Authors, https://github.com/googlefonts/tinos; Copyright 2026 The
Cousine Project Authors, https://github.com/googlefonts/cousine), licensed under the SIL Open Font
License 1.1, from the @fontsource packages at version 5.3.0, served from
`/vendor/arimo/`, `/vendor/tinos/` and `/vendor/cousine/` with their licence
(`LICENSE.txt`). Only the letters a document draws are embedded in its PDF.

The site's own text is set in Inter (Copyright 2020 The Inter Project Authors,
https://github.com/rsms/inter) and its titles in Gabarito (Copyright 2023 The
Gabarito Project Authors, https://github.com/naipefoundry/gabarito), both
licensed under the SIL Open Font License 1.1 and served from this site.

## Colour profile

PDF to PDF/A embeds the sRGB ICC profile `sRGB-v2-magic.icc` from Compact ICC
Profiles by Clinton Ingram (https://github.com/saucecontrol/Compact-ICC-Profiles),
dedicated to the public domain under CC0 1.0. It is kept, unchanged, as base64
in `lib/pdf/pdfa/srgb.ts` (SHA-256
af4efe28f6d311799865f325ba39184a2e978b113ca74124d60af7de22b105f4).

The source code of the MPL-2.0 and GPL-licensed components is available at the
links above, for the exact versions listed.

## Media worker (Word and Excel to PDF)

The media worker's container (`media-worker/Dockerfile`) installs these from
Debian and runs them as separate programs; they aren't linked into our code
or sent to browsers. Their licence texts are in the image under
`/usr/share/doc/<package>/copyright`.

| Component | Licence | Source |
| --- | --- | --- |
| LibreOffice (Writer, Calc and the UNO bridge, `python3-uno`) | MPL-2.0 | https://www.libreoffice.org/about-us/source-code/ |
| Carlito (metric-compatible with Calibri) | SIL Open Font License 1.1 | https://github.com/googlefonts/carlito |
| Caladea (metric-compatible with Cambria) | SIL Open Font License 1.1 | https://github.com/huertatipografica/Caladea |
| Liberation fonts 2.x (metric-compatible with Arial, Times New Roman, Courier New) | SIL Open Font License 1.1 | https://github.com/liberationfonts/liberation-fonts |
| DejaVu fonts | Bitstream Vera licence and public domain (DejaVu changes) | https://dejavu-fonts.github.io/ |
| Noto fonts (`fonts-noto-core`) | SIL Open Font License 1.1 | https://github.com/notofonts |

PDFs made by Word and Excel to PDF embed subsets of the fonts a document
uses, which each of these licences allows. LibreOffice's source code is
available at the link above for the version Debian ships.

## Data

The Sample Finder shows song relationships from
[MusicBrainz](https://musicbrainz.org), whose core data is in the public domain
(CC0 1.0). Credit isn't required; we give it on the tool's page anyway. The
hand-checked sample list in `lib/samples/catalog.ts` was written for this site
from widely published facts.
