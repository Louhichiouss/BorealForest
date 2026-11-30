import { of } from 'rxjs';
import { VirementsComponent } from './virements.component';

describe('VirementsComponent mutation controls', () => {
  function createComponent(): VirementsComponent {
    const auth = { user$: of(null) };
    const center = { selectedCentre$: of('') };
    return new VirementsComponent({} as any, {} as any, center as any, auth as any, { confirm: () => Promise.resolve(true) } as any);
  }

  it('enables only server-capability-gated actions appropriate to a transfer status', () => {
    const component = createComponent();
    const draft: any = { id: 1, status: 'draft' };
    const pending: any = { id: 2, status: 'pending' };
    const confirmed: any = { id: 3, status: 'confirmed' };
    component.transferMutationsEnabled = false;
    component.transferEditEnabled = false;
    component.transferConfirmEnabled = false;
    component.transferCancelEnabled = false;
    expect(component.canEditTransfer(draft)).toBeFalse();
    expect(component.canConfirmTransfer(pending)).toBeFalse();

    component.transferMutationsEnabled = true;
    component.transferEditEnabled = true;
    component.transferConfirmEnabled = true;
    component.transferCancelEnabled = true;
    expect(component.canEditTransfer(draft)).toBeTrue();
    expect(component.canRemoveDraft(draft)).toBeTrue();
    expect(component.canConfirmTransfer(draft)).toBeTrue();
    expect(component.canCancelTransfer(draft)).toBeTrue();
    expect(component.canConfirmTransfer(pending)).toBeTrue();
    expect(component.canCancelTransfer(pending)).toBeTrue();
    expect(component.canEditTransfer(confirmed)).toBeTrue();
    expect(component.canConfirmTransfer(confirmed)).toBeFalse();
    expect(component.canCancelTransfer(confirmed)).toBeFalse();
  });
});
