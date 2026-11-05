/** A labelled input with optional help text and field errors from the server. */
export default function FormField({ id, label, errors, help, ...inputProps }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} name={id} aria-invalid={errors?.length ? true : undefined} {...inputProps} />
      {help && <div className="help">{help}</div>}
      {errors?.length > 0 && (
        <ul className="errorlist">
          {errors.map((message) => <li key={message}>{message}</li>)}
        </ul>
      )}
    </div>
  );
}
