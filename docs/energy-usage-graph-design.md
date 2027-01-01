# Website energy usage graph

## Acceptance criteria

- The Energy Overview panel displays an energy usage graph for a selected local date.
- The graph supports hourly and minute resolution.
- Imported energy is shown in red, exported energy is shown in yellow below the zero axis, and on-site solar consumption (solar generation minus export) is shown in green, matching the Alexa visualisation.
- The API returns timestamps in the requested user time zone and preserves both interval energy (kWh) and graph-ready rate (kW).
- Invalid resolutions return HTTP 400 and the API delegates hourly/minute reads to the matching myenergi history endpoint.

## API

`GET /energy-usage?date=YYYY-MM-DD&zoneId=Europe%2FDublin&resolution=hourly`

`resolution` is `hourly` or `minute`; it defaults to `minute` for API compatibility with the Alexa graph's minute samples.

The response contains localised ISO-8601 timestamps. `exportedKWh` is positive energy exported to the grid; the website applies the negative sign only when plotting it below the axis.
