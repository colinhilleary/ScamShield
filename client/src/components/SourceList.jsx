/** Where a citation leads: the web page itself, or a download of the stored file. */
function SourceLink({ source }) {
  if (source.source_url) {
    return (
      <span>
        <a href={source.source_url} target="_blank" rel="noopener noreferrer">{source.title}</a>
        <span className="source-kind">Website, opens in a new tab</span>
      </span>
    );
  }
  if (source.document_id) {
    return (
      <span>
        <a href={`/api/sources/${source.document_id}/file`} download>{source.title}</a>
        <span className="source-kind">Document, downloads a copy</span>
      </span>
    );
  }
  return <span>{source.title}</span>;
}

/** The numbered sources behind [n] citations, as the server sends them (chat answers and scam checks). */
export default function SourceList({ sources }) {
  if (!sources?.length) return null;
  return (
    <div className="source-list">
      <h3>Sources</h3>
      <ol>
        {sources.map((source) => (
          <li key={source.id}><span className="cite">[{source.number}]</span><SourceLink source={source} /></li>
        ))}
      </ol>
    </div>
  );
}
