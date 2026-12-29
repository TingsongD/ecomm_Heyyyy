import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import Dialog from './Dialog.jsx';

// This action works without an account, network, energy or a responsive chat.
export default function Support() {
  const [open, setOpen] = useState(false);
  return <>
    <button type="button" className="link help-link" onClick={() => setOpen(true)}>Crisis support</button>
    {open && createPortal(<Dialog className="settings-modal" label="Crisis support" onClose={() => setOpen(false)}>
      <h2>Crisis support</h2>
      <p>If you’re in immediate danger, call your local emergency number now.</p>
      <p>In the US or Canada, call or text <b>988</b>. If you can, ask someone you trust to stay with you.</p>
      <p className="muted">This game cannot contact help for you. You can reach out without sending a chat message.</p>
      <button type="button" className="btn primary" data-autofocus onClick={() => setOpen(false)}>Close</button>
    </Dialog>, document.body)}
  </>;
}
