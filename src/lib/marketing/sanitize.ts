import sanitizeHtml from 'sanitize-html';

const styles = ['color', 'background', 'background-color', 'text-align', 'font', 'font-family', 'font-size', 'font-style', 'font-weight', 'line-height', 'letter-spacing', 'text-decoration', 'text-transform', 'width', 'max-width', 'min-width', 'height', 'display', 'vertical-align', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-radius', 'border-collapse', 'border-color', 'margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left', 'padding', 'padding-top', 'padding-right', 'padding-bottom', 'padding-left', 'opacity', 'white-space'];
const harmless = [/^(?!.*(?:url\s*\(|expression|javascript:|@import))[^<>]*$/i];

/**
 * Everything written in the studio is cleaned on the server before it is stored, sent or shown, because teammates and
 * API clients can send HTML too: no scripts, no event handlers, no frames, no forms, no odd link types.
 */
export function cleanHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'a', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote', 'span', 'div', 'img', 'hr', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th', 'center', 'small', 'sup', 'sub', 'code', 'pre', 'font', 'figure', 'figcaption', 'section', 'header', 'footer'],
    allowedAttributes: {
      '*': ['style', 'class', 'align', 'dir', 'lang', 'role', 'title'],
      a: ['href', 'target', 'rel', 'name'],
      img: ['src', 'alt', 'width', 'height', 'border'],
      table: ['width', 'cellpadding', 'cellspacing', 'border', 'bgcolor'],
      td: ['width', 'height', 'valign', 'colspan', 'rowspan', 'bgcolor'],
      th: ['width', 'height', 'valign', 'colspan', 'rowspan', 'bgcolor', 'scope'],
      tr: ['valign', 'bgcolor'],
      font: ['color', 'face', 'size'],
    },
    allowedStyles: { '*': Object.fromEntries(styles.map((name) => [name, harmless])) },
    allowedSchemes: ['http', 'https', 'mailto', 'tel'],
    allowedSchemesByTag: { img: ['http', 'https', 'data'] },
    allowProtocolRelative: false,
  });
}
