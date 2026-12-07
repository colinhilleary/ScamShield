/** A document's title, linked to the page itself when the document is a web page. */
export default function DocumentTitle({ document: doc }) {
  if (doc.source_type === 'url' && doc.source_url) {
    return <a href={doc.source_url} target="_blank" rel="noopener noreferrer">{doc.title}</a>;
  }
  return doc.title;
}
