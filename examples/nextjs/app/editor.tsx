'use client';

import { NovaProseEditor } from '@novaprose/react';
import { useState } from 'react';

/** The editor in a client component: the server renders an empty container, the browser the editor. */
export function Editor({ initial }: { initial: string }) {
  const [html, setHtml] = useState(initial);
  return (
    <>
      <NovaProseEditor
        defaultValue={initial}
        onChange={setHtml}
        init={{
          toolbar: 'undo redo | blocks | bold italic link | bullist numlist',
          menubar: false,
        }}
      />
      <h3>HTML</h3>
      <pre>{html}</pre>
    </>
  );
}
