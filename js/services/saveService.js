const FILE_TYPES = {
  json: { description: 'FlareWebNet JSON', mime: 'application/json', extension: '.json' },
  png: { description: 'PNG image', mime: 'image/png', extension: '.png' },
  pdf: { description: 'PDF document', mime: 'application/pdf', extension: '.pdf' },
  xml: { description: 'FlareWebNet XML', mime: 'application/xml', extension: '.xml' }
};

function escapeXml(value) {
  return String(value).replace(/[<>&"']/g, character => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;'
  })[character]);
}

function projectToXml(project) {
  const nodes = project.nodes.map(node =>
    '    <UnitOperation id="' + escapeXml(node.id) + '" type="' + escapeXml(node.type) +
    '" name="' + escapeXml(node.tag) + '"' +
    (node.calculationStatus ? ' calculationStatus="' + escapeXml(node.calculationStatus) + '"' : '') +
    ' x="' + node.x + '" y="' + node.y + '" />'
  ).join('\n');
  const connections = project.connections.map(connection =>
    '    <Connection fromNode="' + escapeXml(connection.from.nodeId) + '" fromPort="' +
    connection.from.portIndex + '" toNode="' + escapeXml(connection.to.nodeId) + '" toPort="' +
    connection.to.portIndex + '" colour="' + escapeXml(connection.colour) + '" lineWidth="' +
    connection.lineWidth + '" />'
  ).join('\n');
  const annotations = project.annotations.map(annotation =>
    '    <Annotation kind="' + escapeXml(annotation.kind) + '" colour="' +
    escapeXml(annotation.colour) + '" lineWidth="' + annotation.lineWidth + '"><![CDATA[' +
    JSON.stringify(annotation.attributes).replace(/]]>/g, ']]]]><![CDATA[>') +
    ']]></Annotation>'
  ).join('\n');
  const texts = project.texts.map(text =>
    '    <Text x="' + text.x + '" y="' + text.y + '">' + escapeXml(text.text) + '</Text>'
  ).join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<FlareWebNet version="' + (project.version || 1) + '">\n' +
    '  <UnitOperations>\n' + nodes + '\n  </UnitOperations>\n' +
    '  <Connections>\n' + connections + '\n  </Connections>\n' +
    '  <Annotations>\n' + annotations + '\n  </Annotations>\n' +
    '  <Texts>\n' + texts + '\n  </Texts>\n</FlareWebNet>\n';
}

function inlineComputedStyles(source, clone) {
  const properties = [
    'position', 'left', 'top', 'width', 'height', 'display', 'align-items', 'justify-content',
    'transform', 'transform-origin', 'color', 'background', 'background-color', 'border',
    'border-radius', 'font', 'font-family', 'font-size', 'font-weight', 'line-height',
    'text-align', 'white-space', 'fill', 'stroke', 'stroke-width', 'opacity', 'overflow'
  ];
  const computed = getComputedStyle(source);
  clone.setAttribute('style', properties.map(property =>
    property + ':' + computed.getPropertyValue(property)
  ).join(';'));
  [...source.children].forEach((child, index) => {
    if (clone.children[index]) inlineComputedStyles(child, clone.children[index]);
  });
}

function buildSnapshotSvg() {
  const container = document.querySelector('#canvas-container');
  const stage = document.querySelector('#canvas-stage');
  const width = Math.max(1, Math.round(container.clientWidth));
  const height = Math.max(1, Math.round(container.clientHeight));
  const clone = stage.cloneNode(true);
  inlineComputedStyles(stage, clone);
  clone.querySelectorAll('.port,.node-tag-input,#drag-wire').forEach(element => element.remove());
  clone.querySelectorAll('.selected').forEach(element => element.classList.remove('selected'));
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  const background = getComputedStyle(container).backgroundColor;
  const markup = new XMLSerializer().serializeToString(clone);
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + width + '" height="' +
    height + '" viewBox="0 0 ' + width + ' ' + height + '">' +
    '<rect width="100%" height="100%" fill="' + background + '"/>' +
    '<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" ' +
    'style="position:relative;width:' + width + 'px;height:' + height +
    'px;overflow:hidden">' + markup + '</div></foreignObject></svg>';
  return { width, height, svg };
}

async function renderSnapshotCanvas() {
  const snapshot = buildSnapshotSvg();
  const url = URL.createObjectURL(new Blob([snapshot.svg], {
    type: 'image/svg+xml;charset=utf-8'
  }));
  try {
    const image = new Image();
    await new Promise((resolve, reject) => {
      image.onload = resolve;
      image.onerror = () => reject(new Error('The flowsheet image could not be rendered.'));
      image.src = url;
    });
    const output = document.createElement('canvas');
    output.width = snapshot.width;
    output.height = snapshot.height;
    output.getContext('2d').drawImage(image, 0, 0);
    return output;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function dataUrlBytes(dataUrl) {
  const binary = atob(dataUrl.split(',')[1]);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function concatenate(chunks) {
  const length = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  chunks.forEach(chunk => {
    output.set(chunk, offset);
    offset += chunk.length;
  });
  return output;
}

function imagePdf(canvas) {
  const jpeg = dataUrlBytes(canvas.toDataURL('image/jpeg', 0.92));
  const encoder = new TextEncoder();
  const pageWidth = 842;
  const pageHeight = 595;
  const ratio = Math.min(pageWidth / canvas.width, pageHeight / canvas.height);
  const width = canvas.width * ratio;
  const height = canvas.height * ratio;
  const x = (pageWidth - width) / 2;
  const y = (pageHeight - height) / 2;
  const content = 'q ' + width.toFixed(2) + ' 0 0 ' + height.toFixed(2) + ' ' +
    x.toFixed(2) + ' ' + y.toFixed(2) + ' cm /Im0 Do Q';
  const objects = [
    encoder.encode('<< /Type /Catalog /Pages 2 0 R >>'),
    encoder.encode('<< /Type /Pages /Kids [3 0 R] /Count 1 >>'),
    encoder.encode('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' + pageWidth + ' ' +
      pageHeight + '] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>'),
    concatenate([
      encoder.encode('<< /Type /XObject /Subtype /Image /Width ' + canvas.width +
        ' /Height ' + canvas.height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
        jpeg.length + ' >>\nstream\n'),
      jpeg,
      encoder.encode('\nendstream')
    ]),
    encoder.encode('<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream')
  ];
  const chunks = [encoder.encode('%PDF-1.4\n%binary\n')];
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(chunks.reduce((total, chunk) => total + chunk.length, 0));
    chunks.push(encoder.encode((index + 1) + ' 0 obj\n'), object, encoder.encode('\nendobj\n'));
  });
  const xrefOffset = chunks.reduce((total, chunk) => total + chunk.length, 0);
  const rows = offsets.slice(1).map(offset =>
    String(offset).padStart(10, '0') + ' 00000 n \n'
  ).join('');
  chunks.push(encoder.encode(
    'xref\n0 ' + (objects.length + 1) + '\n0000000000 65535 f \n' + rows +
    'trailer\n<< /Size ' + (objects.length + 1) +
    ' /Root 1 0 R >>\nstartxref\n' + xrefOffset + '\n%%EOF'
  ));
  return new Blob([concatenate(chunks)], { type: 'application/pdf' });
}

async function createFile(project, type) {
  if (type === 'json') {
    return new Blob([JSON.stringify(project, null, 2)], { type: FILE_TYPES.json.mime });
  }
  if (type === 'xml') {
    return new Blob([projectToXml(project)], { type: FILE_TYPES.xml.mime });
  }
  const canvas = await renderSnapshotCanvas();
  if (type === 'pdf') return imagePdf(canvas);
  return new Promise(resolve => canvas.toBlob(resolve, FILE_TYPES.png.mime));
}

async function selectDestination(fileName, type) {
  const definition = FILE_TYPES[type];
  if ('showSaveFilePicker' in window) {
    return window.showSaveFilePicker({
      suggestedName: fileName,
      types: [{
        description: definition.description,
        accept: { [definition.mime]: [definition.extension] }
      }]
    });
  }
  return null;
}

async function writeFile(blob, fileName, handle) {
  if (handle) {
    const writable = await handle.createWritable();
    await writable.write(blob);
    await writable.close();
    return;
  }
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = fileName;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export function initSaveService({ getProject, getDefaultName }) {
  const dialog = document.querySelector('#save-dialog');
  const form = document.querySelector('#save-form');
  const nameInput = document.querySelector('#save-file-name');
  const typeSelect = document.querySelector('#save-file-type');
  const saveButton = document.querySelector('#save-confirm');
  const message = document.querySelector('#save-message');

  function updateNameExtension() {
    const extension = FILE_TYPES[typeSelect.value].extension;
    const stem = nameInput.value.trim().replace(/\.(json|png|pdf|xml)$/i, '') ||
      'Untitled flowsheet';
    nameInput.value = stem + extension;
  }

  function open() {
    const defaultName = getDefaultName?.() || 'Untitled flowsheet';
    nameInput.value = defaultName.replace(/\.(json|png|pdf|xml)$/i, '');
    typeSelect.value = 'json';
    updateNameExtension();
    message.hidden = true;
    dialog.showModal();
    nameInput.focus();
    nameInput.select();
  }

  typeSelect.addEventListener('change', updateNameExtension);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    updateNameExtension();
    saveButton.disabled = true;
    message.hidden = true;
    try {
      const type = typeSelect.value;
      const fileName = nameInput.value.trim();
      const handle = await selectDestination(fileName, type);
      const blob = await createFile(getProject(), type);
      if (!blob) throw new Error('The file could not be created.');
      await writeFile(blob, fileName, handle);
      dialog.close('saved');
    } catch (error) {
      if (error?.name !== 'AbortError') {
        message.textContent = error instanceof Error ? error.message : String(error);
        message.hidden = false;
      }
    } finally {
      saveButton.disabled = false;
    }
  });

  return { open };
}
