import { useEffect, useRef, useState } from 'react';
import { codeLanguages, MAX_CODE_LENGTH, MAX_CODE_LINES } from './codeBlock';
import type { CodeBlock, CodeLanguage } from './codeBlock';

interface Props {
  initial: CodeBlock;
  editing: boolean;
  onSave(block: CodeBlock): boolean;
  onClose(): void;
}

export function CodeBlockDialog({ initial, editing, onSave, onClose }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [language, setLanguage] = useState(initial.language);
  const [code, setCode] = useState(initial.code);
  const [error, setError] = useState('');
  useEffect(() => { dialog.current?.showModal(); }, []);

  return <dialog ref={dialog} className="code-dialog" aria-labelledby="code-dialog-title" onCancel={onClose}>
    <form onSubmit={event => {
      event.preventDefault();
      if (code.split(/\r\n|\r|\n/).length > MAX_CODE_LINES) {
        setError(`Use ${MAX_CODE_LINES} lines or fewer.`);
        return;
      }
      if (onSave({ code, language })) onClose();
      else setError(editing ? 'Could not update this code block.' : 'Could not add the code block.');
    }}>
      <h2 id="code-dialog-title">{editing ? 'Edit code block' : 'Add code block'}</h2>
      <label htmlFor="code-language">Language</label>
      <select id="code-language" value={language} onChange={event => setLanguage(event.target.value as CodeLanguage)}>
        {Object.entries(codeLanguages).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select>
      <label htmlFor="code-source">Code</label>
      <textarea autoFocus id="code-source" rows={11} dir="ltr" spellCheck={false} maxLength={MAX_CODE_LENGTH} value={code}
        onChange={event => { setCode(event.target.value); setError(''); }} />
      {error && <p role="alert">{error}</p>}
      <div className="code-dialog-actions">
        <button type="button" className="secondary" onClick={onClose}>Cancel</button>
        <button className="primary" disabled={!code.trim()}>{editing ? 'Save changes' : 'Add code block'}</button>
      </div>
    </form>
  </dialog>;
}
