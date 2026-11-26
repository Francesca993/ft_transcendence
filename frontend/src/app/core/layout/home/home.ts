import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { TranslocoPipe } from '@jsverse/transloco';
import { Session } from '../../auth/session';

interface Feature {
  key: string;
  icon: string;
}

@Component({
  imports: [RouterLink, MatButtonModule, MatCardModule, MatIconModule, TranslocoPipe],
  selector: 'app-home',
  styleUrl: './home.scss',
  templateUrl: './home.html',
})
export class Home {
  protected readonly session = inject(Session);
  protected readonly features: readonly Feature[] = [
    { key: 'organizations', icon: 'groups' },
    { key: 'board', icon: 'view_kanban' },
    { key: 'realtime', icon: 'sync' },
  ];
}
