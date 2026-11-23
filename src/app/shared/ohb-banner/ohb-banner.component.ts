import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-ohb-banner',
  templateUrl: './ohb-banner.component.html',
  styleUrls: ['./ohb-banner.component.css']
})
export class OhbBannerComponent {
  @Input() eyebrow = 'BOREALFOREST · OHB MANAGEMENT';
  @Input() title = '';
  @Input() description = '';
  @Input() image = 'assets/img/ohb3.png';
  @Input() imageAlt = 'Chambre d’oxygénothérapie hyperbare';
  @Input() icon: 'medical' | 'patients' | 'calendar' | 'finance' | 'rfid' | 'settings' = 'medical';

  /** Root-relative asset URL so deep routes resolve the shared banner image. */
  get imageUrl(): string {
    const assetPath = this.image.trim().replace(/\\/g, '/').replace(/^\/+/, '');
    return assetPath.startsWith('assets/') ? `/${assetPath}` : '/assets/img/ohb3.png';
  }
}
