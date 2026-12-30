// Gera um .docx simples no navegador, sem dependência. Blocos: { h }, { p, center }, { table: [[...]] }.
// Timbre: { logo (PNG), name, lines } no cabeçalho de todas as páginas. O número da página sai sempre.
const docxXml = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function docxCrc(bytes) {
  let crc = ~0;
  for (const byte of bytes) { crc ^= byte; for (let i = 0; i < 8; i += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1)); }
  return ~crc >>> 0;
}

function docxZip(files) {
  const encoder = new TextEncoder(), parts = [], central = [];
  let offset = 0;
  const push = (list, fields) => { const view = new DataView(new ArrayBuffer(fields.reduce((n, [size]) => n + size, 0))); let at = 0; for (const [size, value] of fields) { if (size === 2) view.setUint16(at, value, true); else view.setUint32(at, value, true); at += size; } list.push(new Uint8Array(view.buffer)); return at; };
  for (const [path, text] of files) {
    const name = encoder.encode(path), data = typeof text === 'string' ? encoder.encode(text) : text, crc = docxCrc(data);
    const common = [[2, 20], [2, 0x800], [2, 0], [2, 0], [2, 0x21], [4, crc], [4, data.length], [4, data.length], [2, name.length], [2, 0]];
    const size = push(parts, [[4, 0x04034b50], ...common]);
    parts.push(name, data);
    push(central, [[4, 0x02014b50], [2, 20], ...common, [2, 0], [2, 0], [2, 0], [4, 0], [4, offset]]);
    central.push(name);
    offset += size + name.length + data.length;
  }
  const length = central.reduce((n, part) => n + part.length, 0);
  push(central, [[4, 0x06054b50], [2, 0], [2, 0], [2, files.length], [2, files.length], [4, length], [4, offset], [2, 0]]);
  const all = [...parts, ...central], out = new Uint8Array(all.reduce((n, part) => n + part.length, 0));
  let at = 0; for (const part of all) { out.set(part, at); at += part.length; }
  return out;
}

function docxFile(blocks, letterhead = null) {
  // Campo que falta sai realçado: [PREENCHER: CPF]
  const runs = (text, bold) => String(text ?? '').split(/(\[PREENCHER: [^\]]+\])/).filter(Boolean).map(part => `<w:r><w:rPr>${bold ? '<w:b/>' : ''}${part.startsWith('[PREENCHER: ') ? '<w:highlight w:val="yellow"/>' : ''}</w:rPr>${part.split('\n').map(line => `<w:t xml:space="preserve">${docxXml(line)}</w:t>`).join('<w:br/>')}</w:r>`).join('');
  const paragraph = (text, { bold = false, align = 'both', after = 120, next = false } = {}) => `<w:p><w:pPr>${next ? '<w:keepNext/>' : ''}<w:spacing w:after="${after}"/><w:jc w:val="${align}"/></w:pPr>${runs(text, bold)}</w:p>`;
  const table = rows => `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map(b => `<w:${b} w:val="single" w:sz="4" w:color="999999"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${rows[0].map(() => `<w:gridCol w:w="${Math.floor(9000 / rows[0].length)}"/>`).join('')}</w:tblGrid>${rows.map((row, i) => `<w:tr>${i ? '' : '<w:trPr><w:tblHeader/></w:trPr>'}${row.map(cell => `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9000 / row.length)}" w:type="dxa"/></w:tcPr>${paragraph(cell, { bold: !i, align: 'left', after: 20 })}</w:tc>`).join('')}</w:tr>`).join('')}</w:tbl><w:p/>`;
  const body = blocks.map(b => b.table ? table(b.table) : b.h ? paragraph(b.h, { bold: true, align: b.center ? 'center' : 'left', next: true }) : paragraph(b.p, { align: b.center ? 'center' : b.p.includes('\n') ? 'left' : 'both' })).join('');
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
  const ns = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const small = '<w:color w:val="555555"/><w:sz w:val="16"/>';
  const field = code => `<w:r><w:rPr>${small}</w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr>${small}</w:rPr><w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r><w:rPr>${small}</w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr>${small}</w:rPr><w:t>1</w:t></w:r><w:r><w:rPr>${small}</w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  const label = text => `<w:r><w:rPr>${small}</w:rPr><w:t xml:space="preserve">${text}</w:t></w:r>`;
  const lines = (letterhead?.lines || []).filter(Boolean), logo = letterhead?.logo, hasHeader = Boolean(logo || letterhead?.name || lines.length);
  // 5,6 cm de largura, na proporção do próprio arquivo (largura e altura estão nos bytes 16 a 23 do PNG).
  const size = logo && new DataView(logo.buffer, logo.byteOffset), cx = 2016000, cy = logo ? Math.round(cx * size.getUint32(20) / size.getUint32(16)) : 0, a = 'http://schemas.openxmlformats.org/drawingml/2006';
  const picture = logo ? `<w:p><w:pPr><w:spacing w:after="60"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline xmlns:wp="${a}/wordprocessingDrawing" distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="1" name="Logotipo" descr="Brito Peovezan, Advocacia e Consultoria"/><a:graphic xmlns:a="${a}/main"><a:graphicData uri="${a}/picture"><pic:pic xmlns:pic="${a}/picture"><pic:nvPicPr><pic:cNvPr id="1" name="logo.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>` : '';
  const header = `${picture}${letterhead?.name ? `<w:p><w:pPr><w:spacing w:after="20"/><w:jc w:val="center"/></w:pPr><w:r><w:rPr><w:b/><w:sz w:val="28"/></w:rPr><w:t xml:space="preserve">${docxXml(letterhead.name)}</w:t></w:r></w:p>` : ''}<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="6" w:color="999999"/></w:pBdr><w:spacing w:after="240"/><w:jc w:val="center"/></w:pPr>${label(docxXml(lines.join(' · ')))}</w:p>`;
  const part = (name, type) => `<Override PartName="/word/${name}.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.${type}+xml"/>`;
  return docxZip([
    ['[Content_Types].xml', `${head}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>${part('footer1', 'footer')}${hasHeader ? part('header1', 'header') : ''}</Types>`],
    ['_rels/.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
    ['word/_rels/document.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${hasHeader ? '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/>' : ''}</Relationships>`],
    ['word/footer1.xml', `${head}<w:ftr ${ns}><w:p><w:pPr><w:jc w:val="right"/></w:pPr>${label('Página ')}${field('PAGE')}${label(' de ')}${field('NUMPAGES')}</w:p></w:ftr>`],
    ...(hasHeader ? [['word/header1.xml', `${head}<w:hdr ${ns}>${header}</w:hdr>`]] : []),
    ...(logo ? [['word/media/logo.png', logo], ['word/_rels/header1.xml.rels', `${head}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/logo.png"/></Relationships>`]] : []),
    ['word/styles.xml', `${head}<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="22"/><w:lang w:val="pt-BR"/></w:rPr></w:rPrDefault></w:docDefaults></w:styles>`],
    ['word/document.xml', `${head}<w:document ${ns}><w:body>${body}<w:sectPr>${hasHeader ? '<w:headerReference w:type="default" r:id="rId3"/>' : ''}<w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1418" w:bottom="1418" w:left="1418" w:header="709" w:footer="709" w:gutter="0"/></w:sectPr></w:body></w:document>`]
  ]);
}
