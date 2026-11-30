import { Component, OnDestroy, OnInit } from '@angular/core';
import { Subscription } from 'rxjs';
import { AdminPopupRequest, AdminPopupService } from './admin-popup.service';

@Component({
  selector: 'app-admin-popup-host',
  templateUrl: './admin-popup-host.component.html',
  styleUrls: ['./admin-popup-host.component.css']
})
export class AdminPopupHostComponent implements OnInit, OnDestroy {
  readonly request$ = this.popup.current$;
  promptValue = '';
  private requestSubscription?: Subscription;

  constructor(private popup: AdminPopupService) {}

  ngOnInit(): void {
    this.requestSubscription = this.request$.subscribe(request => {
      if (request?.kind === 'prompt') this.promptValue = request.initialValue || '';
    });
  }

  ngOnDestroy(): void { this.requestSubscription?.unsubscribe(); }
  finish(value: boolean | string | null): void { this.popup.complete(value); }
  isDecision(request: AdminPopupRequest): boolean { return request.kind === 'confirm' || request.kind === 'prompt'; }
}
