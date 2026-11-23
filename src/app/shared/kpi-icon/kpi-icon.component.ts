import { Component, Input } from '@angular/core';

@Component({
  selector: 'app-kpi-icon',
  templateUrl: './kpi-icon.component.html',
  styleUrls: ['./kpi-icon.component.css']
})
export class KpiIconComponent {
  @Input() name = 'medical';
}
