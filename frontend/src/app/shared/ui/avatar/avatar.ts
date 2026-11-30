import { Component, computed, input, linkedSignal } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';

@Component({
  selector: 'app-avatar',
  imports: [MatIconModule],
  styleUrl: './avatar.scss',
  templateUrl: './avatar.html',
  host: { '[style.--avatar-size]': 'size() + "px"' },
})
export class Avatar {
  readonly userId = input.required<string>();
  readonly version = input<string | null>();
  readonly size = input(40);
  readonly alt = input('');

  protected readonly src = computed(() => {
    const base = `/api/users/${encodeURIComponent(this.userId())}/avatar`;
    const version = this.version();
    return version ? `${base}?v=${encodeURIComponent(version)}` : base;
  });

  protected readonly failed = linkedSignal({ source: this.src, computation: () => false });
}
