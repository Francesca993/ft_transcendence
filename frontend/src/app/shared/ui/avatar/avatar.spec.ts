import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Avatar } from './avatar';

describe('Avatar', () => {
  let fixture: ComponentFixture<Avatar>;
  let el: HTMLElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [Avatar] }).compileComponents();
    fixture = TestBed.createComponent(Avatar);
    el = fixture.nativeElement;
    fixture.componentRef.setInput('userId', 'u1');
  });

  it('loads the picture of the user, with the version in the address', async () => {
    fixture.componentRef.setInput('version', 'abc.png');
    fixture.componentRef.setInput('alt', 'Ada');
    await fixture.whenStable();
    const img = el.querySelector('img')!;
    expect(img.getAttribute('src')).toBe('/api/users/u1/avatar?v=abc.png');
    expect(img.getAttribute('alt')).toBe('Ada');
  });

  it('shows an icon when the picture cannot be loaded, and retries when it changes', async () => {
    await fixture.whenStable();
    el.querySelector('img')!.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(el.querySelector('img')).toBeNull();
    expect(el.querySelector('mat-icon')).not.toBeNull();

    fixture.componentRef.setInput('version', 'new.png');
    await fixture.whenStable();
    expect(el.querySelector('img')?.getAttribute('src')).toBe('/api/users/u1/avatar?v=new.png');
  });
});
