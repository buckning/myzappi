import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { EnergyUsageResolution, EnergyUsageResponse } from './energyUsage.interface';

export interface EnergyCostResponse {
  currency: string;
  importCost: number;
  exportCost: number;
  totalCost: number;
}

@Injectable({
  providedIn: 'root'
})
export class EnergyUsageService {
  private readonly energyUsageUrl = 'https://api.myzappiunofficial.com/energy-usage';
  private readonly energyCostUrl = 'https://api.myzappiunofficial.com/energy-cost';

  constructor(private readonly http: HttpClient) { }

  getEnergyUsage(
    bearerToken: string | null | undefined,
    date: string,
    zoneId: string,
    resolution: EnergyUsageResolution
  ): Observable<EnergyUsageResponse> {
    const params = this.dayParams(date, zoneId).set('resolution', resolution);
    return this.getDailyData<EnergyUsageResponse>(this.energyUsageUrl, bearerToken, params);
  }

  getEnergyCost(
    bearerToken: string | null | undefined,
    date: string,
    zoneId: string
  ): Observable<EnergyCostResponse> {
    return this.getDailyData<EnergyCostResponse>(this.energyCostUrl, bearerToken, this.dayParams(date, zoneId));
  }

  private dayParams(date: string, zoneId: string): HttpParams {
    return new HttpParams().set('date', date).set('zoneId', zoneId);
  }

  private getDailyData<T>(
    url: string,
    bearerToken: string | null | undefined,
    params: HttpParams
  ): Observable<T> {
    const headers = new HttpHeaders({
      'Content-Type': 'application/json',
      'Authorization': bearerToken ?? ''
    });
    return this.http.get<T>(url, {
      headers,
      params,
      withCredentials: true
    });
  }
}
