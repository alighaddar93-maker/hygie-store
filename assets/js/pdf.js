/* ============================================================
   Hygie Store — générateur de PDF minimal, sans dépendance
   ------------------------------------------------------------
   window.print() ne fonctionne pas dans une application installée
   sur Android : on fabrique donc le fichier PDF nous-mêmes, ce qui
   marche partout et hors connexion.
   Format A4, polices Helvetica / Helvetica-Bold (intégrées aux
   lecteurs PDF, rien à embarquer), encodage WinAnsi (accents
   français corrects).
   ============================================================ */

const PDF = (() => {
  const W = 595.28, H = 841.89;   // A4 en points

  /* Largeur du texte : Arial et Helvetica ont les mêmes métriques,
     on laisse donc le navigateur mesurer pour nous. */
  const measure = (() => {
    const ctx = document.createElement('canvas').getContext('2d');
    return (str, size, bold) => {
      ctx.font = (bold ? 'bold ' : '') + size + 'px Helvetica, Arial, sans-serif';
      return ctx.measureText(str).width;
    };
  })();

  // caractères dont le code WinAnsi diffère de l'Unicode
  const WINANSI = {
    '€': 0x80, '‚': 0x82, 'ƒ': 0x83, '„': 0x84, '…': 0x85,
    '†': 0x86, '‡': 0x87, 'ˆ': 0x88, '‰': 0x89, 'Š': 0x8A,
    '‹': 0x8B, 'Œ': 0x8C, 'Ž': 0x8E, '‘': 0x91, '’': 0x92,
    '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97,
    '˜': 0x98, '™': 0x99, 'š': 0x9A, '›': 0x9B, 'œ': 0x9C,
    'ž': 0x9E, 'Ÿ': 0x9F,
    // caractères sans équivalent WinAnsi : on prend le plus proche
    '−': 0x2D, '‒': 0x2D, '‐': 0x2D,   // moins mathématique, tirets
    '·': 0xB7, '×': 0xD7,
    ' ': 0x20, ' ': 0x20, ' ': 0x20   // espaces insécables → espace normale
  };

  function escape(str) {
    let out = '';
    for (const ch of String(str)) {
      const code = WINANSI[ch] !== undefined ? WINANSI[ch] : ch.codePointAt(0);
      const b = code <= 255 ? code : 63;             // '?' si non représentable
      if (b === 40 || b === 41 || b === 92) out += '\\' + String.fromCharCode(b);
      else if (b < 32 || b > 126) out += '\\' + b.toString(8).padStart(3, '0');
      else out += String.fromCharCode(b);
    }
    return out;
  }

  function Doc() {
    this.pages = [];
    this.newPage();
  }

  Doc.prototype.newPage = function () {
    this.ops = [];
    this.pages.push(this.ops);
    return this;
  };

  /* Le repère PDF part du bas : on convertit pour raisonner depuis le haut. */
  Doc.prototype.text = function (str, x, y, opt = {}) {
    const { size = 10, bold = false, align = 'left', gray = 0 } = opt;
    const s = String(str == null ? '' : str);
    if (!s) return 0;
    const w = measure(s, size, bold);
    const tx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.ops.push(
      `BT /${bold ? 'F2' : 'F1'} ${size} Tf ${gray} g ` +
      `1 0 0 1 ${tx.toFixed(2)} ${(H - y).toFixed(2)} Tm (${escape(s)}) Tj ET`
    );
    return w;
  };

  /* Coupe un texte trop long pour la largeur donnée. */
  Doc.prototype.clip = function (str, maxWidth, size, bold) {
    let s = String(str == null ? '' : str);
    if (measure(s, size, bold) <= maxWidth) return s;
    while (s.length > 1 && measure(s + '…', size, bold) > maxWidth) s = s.slice(0, -1);
    return s + '…';
  };

  Doc.prototype.line = function (x1, y1, x2, y2, width = 0.5, gray = 0) {
    this.ops.push(
      `${gray} G ${width} w ${x1.toFixed(2)} ${(H - y1).toFixed(2)} m ` +
      `${x2.toFixed(2)} ${(H - y2).toFixed(2)} l S`
    );
  };

  Doc.prototype.rect = function (x, y, w, h, opt = {}) {
    const { fill = null, stroke = null, width = 0.7 } = opt;
    let s = '';
    if (fill !== null) s += `${fill} g `;
    if (stroke !== null) s += `${stroke} G ${width} w `;
    s += `${x.toFixed(2)} ${(H - y - h).toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re `;
    s += (fill !== null && stroke !== null) ? 'B' : (fill !== null) ? 'f' : 'S';
    this.ops.push(s);
  };

  Doc.prototype.blob = function () {
    const objs = [];
    const n = this.pages.length;

    objs[1] = '<< /Type /Catalog /Pages 2 0 R >>';
    objs[2] = `<< /Type /Pages /Kids [${
      Array.from({ length: n }, (_, i) => `${5 + i * 2} 0 R`).join(' ')
    }] /Count ${n} >>`;
    objs[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
    objs[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';

    this.pages.forEach((ops, i) => {
      const content = ops.join('\n');
      objs[5 + i * 2] =
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] ` +
        `/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R >>`;
      objs[6 + i * 2] = `<< /Length ${content.length} >>\nstream\n${content}\nendstream`;
    });

    let out = '%PDF-1.4\n';
    const offsets = [];
    for (let i = 1; i < objs.length; i++) {
      offsets[i] = out.length;
      out += `${i} 0 obj\n${objs[i]}\nendobj\n`;
    }
    const xref = out.length;
    out += `xref\n0 ${objs.length}\n0000000000 65535 f \n`;
    for (let i = 1; i < objs.length; i++) {
      out += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
    }
    out += `trailer\n<< /Size ${objs.length} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;

    // chaque caractère vaut un octet : la conversion est directe
    const bytes = new Uint8Array(out.length);
    for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0xff;
    return new Blob([bytes], { type: 'application/pdf' });
  };

  return {
    create: () => new Doc(),
    WIDTH: W,
    HEIGHT: H,
    measure
  };
})();
