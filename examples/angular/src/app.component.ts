import { Component, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { NovaProseEditorComponent } from '@novaprose/angular';

/**
 * NovaProse as a field of a reactive form: the form control holds the HTML, the editor reads and
 * writes it (ControlValueAccessor), and validators work as with any input.
 */
@Component({
  selector: 'app-root',
  imports: [NovaProseEditorComponent, ReactiveFormsModule],
  template: `
    <main>
      <h1>NovaProse + Angular</h1>
      <form [formGroup]="form" (ngSubmit)="save()">
        <novaprose-editor
          formControlName="body"
          [init]="{
            toolbar: 'undo redo | blocks | bold italic link | bullist numlist',
            menubar: false,
          }"
          placeholder="Write something…"
        />
        <p>
          <button type="submit" [disabled]="form.invalid">Save</button>
          @if (saved()) {
            <span role="status">Saved {{ saved() }} characters of HTML.</span>
          }
        </p>
      </form>
      <h2>HTML</h2>
      <pre>{{ form.value.body }}</pre>
    </main>
  `,
})
export class AppComponent {
  readonly form = new FormGroup({
    body: new FormControl('<p>Hello from <strong>Angular</strong>. Edit this text.</p>', {
      nonNullable: true,
      validators: [Validators.required],
    }),
  });
  readonly saved = signal(0);

  save(): void {
    this.saved.set(this.form.getRawValue().body.length);
  }
}
