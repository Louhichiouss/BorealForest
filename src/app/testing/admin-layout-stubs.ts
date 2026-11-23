import { Component } from '@angular/core';

/** Explicit shallow-test host for page components that delegate the shell. */
@Component({ selector: 'app-admin-layout', template: '<ng-content></ng-content>' })
export class AdminLayoutStubComponent {}

/** The material page test does not exercise the banner implementation. */
@Component({ selector: 'app-ohb-banner', template: '' })
export class OhbBannerStubComponent {}

@Component({ selector: 'app-kpi-icon', template: '' })
export class KpiIconStubComponent {}
