import assert from "node:assert/strict";
import { describe, it } from "node:test";
// jszip comes with mammoth: it builds a real (minimal) .docx for the test.
import JSZip from "jszip";
import { DOCX_MAX_CHARS, docxToText, isDocx } from "./docx";

async function docx(bodyXml: string): Promise<Buffer> {
  const zip = new JSZip();
  zip.file(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`,
  );
  zip.file(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
  );
  zip.file(
    "word/document.xml",
    `<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${bodyXml}</w:body></w:document>`,
  );
  return zip.generateAsync({ type: "nodebuffer" });
}

const para = (text: string, bold = false) =>
  `<w:p><w:r>${bold ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

describe("Word (.docx) para a IA", () => {
  it("reconhece o .docx pelos bytes, não pelo nome", async () => {
    assert.equal(isDocx(await docx(para("Contrato"))), true);
    assert.equal(isDocx(Buffer.from("%PDF-1.7 ...")), false);
    // Um ZIP qualquer (não é Word) fica de fora.
    const other = new JSZip();
    other.file("planilha.csv", "a,b");
    assert.equal(isDocx(await other.generateAsync({ type: "nodebuffer" })), false);
  });

  it("devolve o texto com a formatação simples (negrito vira <strong>)", async () => {
    const text = await docxToText(await docx(para("CLÁUSULA 1ª", true) + para("O locatário cuida do óleo.")));
    assert.ok(text);
    assert.match(text, /<strong>CLÁUSULA 1ª<\/strong>/);
    assert.match(text, /O locatário cuida do óleo\./);
  });

  it("Word sem texto devolve null (a tela recusa com explicação)", async () => {
    assert.equal(await docxToText(await docx("<w:p/>")), null);
  });

  it("arquivo que não abre devolve null, nunca estoura", async () => {
    assert.equal(await docxToText(Buffer.from("PK\x03\x04 lixo word/document.xml")), null);
  });

  it("texto muito longo é cortado com aviso", async () => {
    const text = await docxToText(await docx(para("x".repeat(DOCX_MAX_CHARS + 500))));
    assert.ok(text);
    assert.match(text, /texto cortado/);
    assert.ok(text.length < DOCX_MAX_CHARS + 200);
  });
});
