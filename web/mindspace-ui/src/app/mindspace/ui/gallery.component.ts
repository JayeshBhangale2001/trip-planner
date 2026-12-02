import {
  AfterViewInit,
  Component,
  DestroyRef,
  ElementRef,
  inject,
  signal,
  viewChild,
} from '@angular/core';

@Component({
  selector: 'app-component-gallery',
  standalone: true,
  styles: ':host { display: block; height: 100dvh; overflow: auto; }',
  template: '<div #surface></div>@if (error()) { <p role="alert">{{ error() }}</p> }',
})
export class ComponentGalleryComponent implements AfterViewInit {
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('surface');
  private readonly destroy = inject(DestroyRef);
  private root?: import('react-dom/client').Root;
  private alive = true;
  protected readonly error = signal('');
  constructor() {
    this.destroy.onDestroy(() => {
      this.alive = false;
      this.root?.unmount();
    });
  }
  async ngAfterViewInit() {
    try {
      const [react, client, { ComponentGallery }] = await Promise.all([
        import('react'),
        import('react-dom/client'),
        import('./gallery'),
      ]);
      if (!this.alive) return;
      const React = (react as unknown as { default?: typeof react }).default ?? react;
      const dom = (client as unknown as { default?: typeof client }).default ?? client;
      this.root = dom.createRoot(this.host().nativeElement);
      this.root.render(React.createElement(ComponentGallery));
    } catch (e) {
      if (this.alive)
        this.error.set('Could not load the component gallery. ' + (e as Error).message);
    }
  }
}
