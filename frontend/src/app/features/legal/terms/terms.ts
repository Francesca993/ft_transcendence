import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  imports: [TranslocoPipe],
  selector: 'app-terms',
  styleUrl: './terms.scss',
  templateUrl: './terms.html',
})
export class Terms {
  // Each key is a section in i18n under terms.sections.<key>.title / .text
  protected readonly sections = [
    'service',
    'account',
    'organizations',
    'content',
    'conduct',
    'suspension',
    'liability',
    'changes',
  ];
}
