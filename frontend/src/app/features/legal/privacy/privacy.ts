import { Component } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  imports: [TranslocoPipe],
  selector: 'app-privacy',
  styleUrl: './privacy.scss',
  templateUrl: './privacy.html',
})
export class Privacy {
  // Each key is a section in i18n under privacy.sections.<key>.title / .text
  protected readonly sections = [
    'controller',
    'data',
    'purposes',
    'sharing',
    'storage',
    'security',
    'retention',
    'rights',
    'changes',
  ];
}
