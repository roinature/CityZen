/**
 * Real US figures behind the city's economy: what things cost, use and serve.
 *
 * Reference data only, so a number is argued about in one place. Utility demand,
 * plant output and service capacities are worked out from it in capacity.ts,
 * prices, upkeep and taxes in money.ts and buildCosts.ts.
 *
 * Rules:
 * - Every figure names its source. One without a source belongs in
 *   REAL_WORLD_GAPS, not here with a guess.
 * - `value` is as published, in the dollars of `year`. Use `dollars2025` to compare.
 * - Anything worked out from several figures goes in REAL_DERIVED, as arithmetic.
 *
 * Collected December 2026.
 */

export interface RealSource {
  title: string;
  url: string;
  /**
   * `page`: the figure was read on the source itself. `excerpt`: the site blocks
   * automated reading, so it was read in a search excerpt. Check those by hand
   * before leaning on them.
   */
  checked: 'page' | 'excerpt';
}

export const REAL_SOURCES = {
  fredCpi: { title: 'FRED CPIAUCNS: CPI-U, all items, not seasonally adjusted', url: 'https://fred.stlouisfed.org/series/CPIAUCNS', checked: 'page' },
  kffBeds: { title: 'KFF: Total hospital beds (AHA Annual Survey)', url: 'https://www.kff.org/state-health-policy-data/state-indicator/total-hospital-beds/', checked: 'page' },
  kffDay: { title: 'KFF: Hospital expenses per adjusted inpatient day (AHA Annual Survey)', url: 'https://www.kff.org/health-costs/state-indicator/expenses-per-inpatient-day/', checked: 'page' },
  cdcBirths: { title: 'CDC FastStats: Births', url: 'https://www.cdc.gov/nchs/fastats/births.htm', checked: 'page' },
  cdcDeaths: { title: 'CDC FastStats: Deaths', url: 'https://www.cdc.gov/nchs/fastats/deaths.htm', checked: 'page' },
  censusHouseholds: { title: "Census Bureau: America's Families and Living Arrangements", url: 'https://content.govdelivery.com/accounts/USCENSUS/bulletins/4352b08', checked: 'excerpt' },
  blsLabor: { title: 'BLS Current Population Survey, 2025 annual averages', url: 'https://www.bls.gov/cps/cpsaat05.htm', checked: 'excerpt' },
  blsEarnings: { title: 'BLS: Median weekly earnings were $1,204 in 2025', url: 'https://www.bls.gov/opub/ted/2026/median-weekly-earnings-were-1204-in-2025.htm', checked: 'excerpt' },
  blsPolice: { title: 'BLS Occupational Outlook Handbook: Police and detectives', url: 'https://www.bls.gov/ooh/protective-service/police-and-detectives.htm', checked: 'page' },
  blsFire: { title: 'BLS Occupational Outlook Handbook: Firefighters', url: 'https://www.bls.gov/ooh/protective-service/firefighters.htm', checked: 'page' },
  blsCompensation: { title: 'BLS: Employer Costs for Employee Compensation, state and local government', url: 'https://www.bls.gov/news.release/ecec.nr0.htm', checked: 'page' },
  tpcLocalRevenue: { title: 'Tax Policy Center: Sources of revenue for state and local governments', url: 'https://taxpolicycenter.org/briefing-book/what-are-sources-revenue-state-and-local-governments', checked: 'excerpt' },
  tpcPolice: { title: 'Tax Policy Center: State and local police expenditures, 2021', url: 'https://www.taxpolicycenter.org/fiscal-fact/state-and-local-police-expenditures-2021', checked: 'excerpt' },
  bondBuyer: { title: 'The Bond Buyer: Munis ended 2025 firmer in spots', url: 'https://www.bondbuyer.com/news/munis-ended-2025-firmer-in-spots-in-the-black', checked: 'excerpt' },
  fredFire: { title: 'FRED G160861A027NBEA: State and local current expenditures, fire', url: 'https://fred.stlouisfed.org/data/G160861A027NBEA', checked: 'page' },
  usfaStations: { title: 'USFA National Fire Department Registry summary, 2020', url: 'https://www.usfa.fema.gov/downloads/pdf/registry_summary_2020.pdf', checked: 'page' },
  schertzFire: { title: 'Community Impact: Schertz allocates $9.72M for new fire station', url: 'https://communityimpact.com/san-antonio/northeast-san-antonio-metrocom/government/2025/10/27/schertz-city-council-allocates-972m-for-new-fire-station', checked: 'page' },
  lynchburgPolice: { title: 'WDBJ7: Lynchburg Police open new headquarters', url: 'https://www.wdbj7.com/2025/06/27/lynchburg-police-celebrate-grand-opening-new-headquarters/', checked: 'page' },
  penobscotJail: { title: 'Bangor Daily News: Penobscot County Jail plans', url: 'https://www.bangordailynews.com/?p=3649244', checked: 'page' },
  eiaPlants: { title: 'EIA / Sargent & Lundy: Capital Cost and Performance Characteristics for AEO2025, Table 1-2', url: 'https://www.eia.gov/analysis/studies/powerplants/capitalcost/pdf/capital_cost_AEO2025.pdf', checked: 'page' },
  eiaHomes: { title: 'EIA Today in Energy: US residential electricity use and price, 2024', url: 'https://www.eia.gov/todayinenergy/detail.php?id=65244', checked: 'page' },
  eiaCommercial: { title: 'EIA CBECS 2018, Table C14', url: 'https://www.eia.gov/consumption/commercial/data/2018/ce/pdf/c14.pdf', checked: 'page' },
  usgsWater: { title: 'USGS: Estimated use of water in the United States in 2015', url: 'https://www.usgs.gov/news/national-news-release/water-use-across-united-states-declines-levels-not-seen-1970', checked: 'excerpt' },
  seymourWater: { title: 'WaterWorld: Indiana American Water, Seymour treatment plant', url: 'https://waterworld.com/drinking-water-treatment/distribution/press-release/55306705/indiana-american-water-breaks-ground-on-50-million-water-treatment-facility', checked: 'page' },
  epaWastewater: { title: 'EPA: 2022 Clean Watersheds Needs Survey cost estimation methods, Tables 2-3 and 3-2', url: 'https://www.epa.gov/system/files/documents/2024-05/2022-cwns-cost-estimation-tool-methods.pdf', checked: 'page' },
  epaWaste: { title: 'EPA: Facts and figures about materials, waste and recycling', url: 'https://www.epa.gov/facts-and-figures-about-materials-waste-and-recycling/national-overview-facts-and-figures-materials', checked: 'page' },
  ardot: { title: 'Arkansas DOT: Estimated costs per mile (revised January 2026)', url: 'https://media.ark.org/ardot/2025-CPM-Report.pdf', checked: 'page' },
  freightWaves: { title: 'FreightWaves commentary: Do you want to build a freight railroad?', url: 'https://www.freightwaves.com/news/commentary-do-you-want-to-build-a-freight-railroad', checked: 'page' },
  enoBuses: { title: 'Eno Center / CALSTART: Transit bus procurement explorer', url: 'https://enotrans.org/transit-bus-procurement-explorer', checked: 'page' },
  mckinneyAirport: { title: 'Community Impact: McKinney National Airport terminal', url: 'https://communityimpact.com/mckinney/development/cleared-for-takeoff-work-begins-on-46000-square-foot-commercial-terminal-at-mckinney-national-airport/', checked: 'page' },
  ncSchools: { title: 'North Carolina DPI: Average school construction costs, 2020-2025', url: 'https://www.dpi.nc.gov/documents/schoolplanning/nc-school-construction-costs-year-2020-2025/download', checked: 'page' },
  ncesSize: { title: 'NCES Digest, Table 216.75: Average enrollment of public schools', url: 'https://nces.ed.gov/programs/digest/d21/tables/dt21_216.75.asp', checked: 'page' },
  ncesSpending: { title: 'NCES Digest, Table 236.55: Expenditure per pupil', url: 'https://nces.ed.gov/programs/digest/d25/tables/dt25_236.55.asp', checked: 'page' },
  imlsLibraries: { title: 'IMLS Public Libraries Survey, FY 2018 tables', url: 'https://www.imls.gov/sites/default/files/2021-02/fy2018_pls_tables.pdf', checked: 'page' },
  tplParks: { title: 'Axios: 2025 ParkScore (Trust for Public Land)', url: 'https://www.axios.com/local/washington-dc/2025/05/21/best-public-parks-in-us-dc', checked: 'excerpt' },
  kcStadium: { title: "Front Office Sports: Kansas City's $117M soccer stadium", url: 'https://frontofficesports.com/kansas-citys-117m-made-for-soccer-stadium-nearly-complete', checked: 'page' },
  eiaFossilFactors: { title: 'EIA Electric Power Annual, Table 4.8.A: Capacity factors, fossil fuels', url: 'https://www.eia.gov/electricity/annual/html/epa_04_08_a.html', checked: 'page' },
  eiaCleanFactors: { title: 'EIA Electric Power Annual, Table 4.8.B: Capacity factors, other sources', url: 'https://www.eia.gov/electricity/annual/html/epa_04_08_b.html', checked: 'page' },
  doeWind: { title: 'DOE: Land-Based Wind Market Report, 2024 edition', url: 'https://www.energy.gov/cmei/systems/land-based-wind-market-report-2024-edition', checked: 'page' },
  eiaFactories: { title: 'EIA MECS 2018, Table 11.1: Electricity components of net demand', url: 'https://www.eia.gov/consumption/manufacturing/data/2018/pdf/Table11_1.pdf', checked: 'page' },
  blsFactories: { title: 'BLS Current Employment Statistics, Table 6a, 2018', url: 'https://www.bls.gov/ces/data/employment-and-earnings/2018/table6a_201812.pdf', checked: 'excerpt' },
  eiaBuildings: { title: 'EIA CBECS 2018, Table C22', url: 'https://www.eia.gov/consumption/commercial/data/2018/ce/pdf/c22.pdf', checked: 'page' },
  eiaBuildingWater: { title: 'EIA CBECS 2012: Water consumption in large buildings', url: 'https://www.eia.gov/consumption/commercial/reports/2012/water/', checked: 'page' },
  aceeeWater: { title: 'ACEEE 2009: Energy use of water and wastewater plants (citing EPRI)', url: 'https://www.aceee.org/files/proceedings/2009/data/papers/6_83.pdf', checked: 'page' },
  aceeeSupply: { title: 'ACEEE 2005: Saving energy in the municipal water and wastewater sector (citing EPRI)', url: 'https://www.aceee.org/files/proceedings/2005/data/papers/SS05_Panel05_Paper05.pdf', checked: 'page' },
  bjsPolice: { title: 'BJS: Census of State and Local Law Enforcement Agencies, 2018', url: 'https://bjs.ojp.gov/sites/g/files/xyckuh236/files/media/document/csllea18st.pdf', checked: 'page' },
  bjsJails: { title: 'BJS: Jail Inmates in 2023', url: 'https://bjs.ojp.gov/document/ji23st.pdf', checked: 'page' },
  ahaHospitals: { title: 'AHA: Fast Facts on US Hospitals, 2026', url: 'https://www.aha.org/statistics/fast-facts-us-hospitals', checked: 'page' },
  hrsaClinics: { title: 'HRSA: Impact of the Health Center Program', url: 'https://bphc.hrsa.gov/about-health-center-program/impact-health-center-program', checked: 'excerpt' },
  ncesEnrollment: { title: 'NCES Fast Facts: Back-to-school statistics, fall 2022 enrollment', url: 'https://nces.ed.gov/fastfacts/display.asp?id=372', checked: 'page' },
  nrpaParks: { title: 'NRPA Agency Performance Review, 2026', url: 'https://www.nrpa.org/globalassets/research/research-reports/2026-agency-performance-review.pdf', checked: 'page' },
  eiaPlantCosts: { title: 'EIA Electric Power Annual, Table 8.4: Average power plant operating expenses', url: 'https://www.eia.gov/electricity/annual/html/epa_08_04.html', checked: 'page' },
  eiaFuelCosts: { title: 'EIA Electric Power Annual, Table 7.4: Average cost of fossil fuels for the electric power industry', url: 'https://www.eia.gov/electricity/annual/html/epa_07_04.html', checked: 'page' },
  eiaPrices: { title: 'EIA Electric Power Annual, Table 2.10: Average price of electricity by sector', url: 'https://www.eia.gov/electricity/annual/html/epa_02_10.html', checked: 'page' },
  eiaDelivery: { title: 'EIA Today in Energy: Retail electricity prices, 2013-2023', url: 'https://www.eia.gov/todayinenergy/detail.php?id=63064', checked: 'page' },
  waterTariffs: { title: 'Water Online: Tariff trends and affordability in America', url: 'https://www.wateronline.com/doc/tariff-trends-affordability-in-america-0001', checked: 'page' },
  nacwaSurvey: { title: 'NACWA: Financial survey of clean water agencies, executive summary', url: 'https://www.nacwa.org/docs/default-source/Legal-Resources/2015-07-31finsurvey-execsum.pdf', checked: 'excerpt' },
  brokenArrowTank: { title: 'WaterWorld: Broken Arrow brings $12.5M elevated water storage tank online', url: 'https://www.waterworld.com/drinking-water-treatment/distribution/news/55422238/broken-arrow-brings-125m-elevated-water-storage-tank-online', checked: 'page' },
  cummingCosts: { title: 'Autodesk: Commercial construction cost per square foot (citing Cumming)', url: 'https://www.autodesk.com/blogs/construction/commercial-construction-cost-per-square-foot/', checked: 'excerpt' },
  cummingHospital: { title: 'Cumming: The 12 most expensive US cities for construction', url: 'https://cumming-group.com/en/news-insights/news/the-12-most-expensive-us-cities-for-construction/', checked: 'excerpt' },
  ulcLibraries: { title: 'BuilderMuse: Public library construction cost per square foot (citing the Urban Libraries Council)', url: 'https://buildermuse.com/public-works/public-library-construction-cost-per-square-foot/', checked: 'excerpt' },
  nrcUpkeep: { title: 'National Research Council: Committing to the Cost of Ownership', url: 'https://nap.nationalacademies.org/read/9807', checked: 'excerpt' },
  censusDebt: { title: 'Census Bureau: 2019 State and Local Government Finance Table', url: 'https://www.census.gov/newsroom/press-releases/2021/state-local-government-finance-table.html', checked: 'page' },
  erefTipFees: { title: 'Waste Today: EREF study shows landfill tip fees rose sharply in 2022', url: 'https://www.wastetodaymagazine.com/news/eref-study-shows-msw-landfill-tip-fees-rose-sharply-in-2022', checked: 'excerpt' },
  nahbHome: { title: 'NAHB: Cost of constructing a home in 2024', url: 'https://eyeonhousing.org/2025/01/cost-of-constructing-a-home-in-2024/', checked: 'excerpt' },
} as const satisfies Record<string, RealSource>;

export type RealSourceId = keyof typeof REAL_SOURCES;

/** Years the CPI table covers, so every figure in dollars can be restated. */
export type RealYear = 2013 | 2015 | 2018 | 2019 | 2020 | 2021 | 2022 | 2023 | 2024 | 2025 | 2026;

/** Years with no price index here, so only for figures that are not money. */
export type UnpricedYear = 1990 | 2005 | 2009 | 2012;

export interface RealFigure {
  value: number;
  unit: string;
  /** Year the figure describes; for money, also the year of its dollars. */
  year: RealYear | UnpricedYear;
  source: RealSourceId;
  /**
   * `national`: a US-wide statistic or engineering study.
   * `state`: one state's records. `project`: a single real project, so only a ballpark.
   * `opinion`: one expert's estimate.
   */
  basis: 'national' | 'state' | 'project' | 'opinion';
  note?: string;
}

const fig = (
  value: number, unit: string, year: RealFigure['year'], source: RealSourceId,
  basis: RealFigure['basis'] = 'national', note?: string,
): RealFigure => ({ value, unit, year, source, basis, ...(note ? { note } : {}) });

export const REAL_WORLD = {
  people: {
    hospitalBeds2020: fig(789_354, 'beds', 2020, 'kffBeds'),
    hospitalBedsPer1000In2020: fig(2.381150613, 'beds per 1,000 residents', 2020, 'kffBeds'),
    hospitalBeds2021: fig(787_967, 'beds', 2021, 'kffBeds'),
    hospitalBedsPer1000In2021: fig(2.3742, 'beds per 1,000 residents', 2021, 'kffBeds'),
    hospitalBeds2024: fig(775_297, 'beds', 2024, 'kffBeds'),
    hospitalBedsPer1000In2024: fig(2.28, 'beds per 1,000 residents', 2024, 'kffBeds'),
    birthRate: fig(10.7, 'births per 1,000 residents per year', 2024, 'cdcBirths'),
    deathRate: fig(9.034, 'deaths per 1,000 residents per year', 2024, 'cdcDeaths', 'national', 'Published as 903.4 per 100,000.'),
    householdSize: fig(2.5, 'people per household', 2025, 'censusHouseholds'),
    laborParticipation: fig(0.624, 'share of residents aged 16 and over', 2025, 'blsLabor'),
    unemployment: fig(0.043, 'share of the labor force', 2025, 'blsLabor'),
  },

  income: {
    medianWeeklyEarnings: fig(1_204, '$ per week', 2025, 'blsEarnings', 'national', 'Full-time workers, all ages.'),
    policeAnnualWage: fig(77_310, '$ per year', 2025, 'blsPolice', 'national', 'Median wage, before benefits.'),
    firefighterAnnualWage: fig(59_280, '$ per year', 2025, 'blsFire', 'national', 'Median wage, before benefits.'),
    publicWorkerHourlyCost: fig(66.45, '$ per hour worked', 2026, 'blsCompensation', 'national', 'June 2026, wages plus benefits.'),
    publicWorkerWageShare: fig(0.612, 'share of compensation paid as wages', 2026, 'blsCompensation'),
  },

  finance: {
    localGeneralRevenue: fig(2.0e12, '$ per year, all US local governments', 2021, 'tpcLocalRevenue', 'national', 'Published rounded to $0.1 trillion. Includes school districts.'),
    localTransferShare: fig(0.37, 'share of local revenue from state and federal transfers', 2021, 'tpcLocalRevenue', 'national', 'Raised by pandemic aid.'),
    municipalBondYield30: fig(0.0424, 'yield per year', 2025, 'bondBuyer', 'national', '30-year AAA, MMD scale, last trading days of 2025. Lower-rated towns pay more.'),
    municipalBondYield10: fig(0.0276, 'yield per year', 2025, 'bondBuyer', 'national', '10-year AAA, same scale.'),
    municipalBondYield5: fig(0.0241, 'yield per year', 2025, 'bondBuyer', 'national', '5-year AAA, same scale.'),
    stateAndLocalDebt: fig(3.17e12, '$ outstanding, all US state and local governments', 2019, 'censusDebt'),
    localDebtShare: fig(0.63, 'share of that debt owed by local governments', 2019, 'censusDebt'),
  },

  power: {
    homeMonthlyUse: fig(865, 'kWh per household per month', 2024, 'eiaHomes', 'national', 'Per residential customer.'),
    homePrice: fig(0.165, '$ per kWh', 2024, 'eiaHomes'),
    commercialUsePerWorker: fig(13_700, 'kWh per worker per year', 2018, 'eiaCommercial'),
    commercialPrice: fig(0.1275, '$ per kWh', 2024, 'eiaPrices'),
    industrialPrice: fig(0.0813, '$ per kWh', 2024, 'eiaPrices'),
    averagePrice: fig(0.1294, '$ per kWh', 2024, 'eiaPrices', 'national', 'All customers.'),
    deliveryShare: fig(0.4, 'share of electric bills that pays for transmission and distribution', 2024, 'eiaDelivery', 'national', 'Published as "nearly 40%".'),
    coalFuel: fig(30.62, '$ per MWh', 2025, 'eiaPlantCosts', 'national', 'All fossil steam plants, most of which burn coal.'),
    petroleumFuel: fig(14.12, '$ per million Btu', 2025, 'eiaFuelCosts', 'national', 'Oil and petroleum coke together, so diesel alone costs somewhat more.'),
    nuclearFuel: fig(6.64, '$ per MWh', 2025, 'eiaPlantCosts'),
    windBuild: fig(1_489, '$ per kW', 2023, 'eiaPlants', 'national', 'Onshore, 200 MW farm.'),
    windFixedOperating: fig(33.06, '$ per kW per year', 2023, 'eiaPlants'),
    solarBuild: fig(1_502, '$ per kW', 2023, 'eiaPlants', 'national', '150 MW farm with single-axis tracking.'),
    solarFixedOperating: fig(20.23, '$ per kW per year', 2023, 'eiaPlants'),
    coalBuild: fig(4_103, '$ per kW', 2023, 'eiaPlants', 'national', '650 MW ultra-supercritical, no carbon capture.'),
    coalFixedOperating: fig(61.6, '$ per kW per year', 2023, 'eiaPlants', 'national', 'Excludes fuel.'),
    coalVariableOperating: fig(6.4, '$ per MWh', 2023, 'eiaPlants', 'national', 'Excludes fuel.'),
    nuclearBuild: fig(7_861, '$ per kW', 2023, 'eiaPlants', 'national', 'Two AP1000 units, 2,156 MW. Excludes financing.'),
    nuclearFixedOperating: fig(156.2, '$ per kW per year', 2023, 'eiaPlants'),
    nuclearVariableOperating: fig(2.52, '$ per MWh', 2023, 'eiaPlants', 'national', 'Excludes fuel.'),
    windTurbineSize: fig(3.4, 'MW per turbine', 2023, 'doeWind', 'national', 'Average of those installed in 2023.'),
    windCapacityFactor: fig(0.343, 'average output as a share of rated output', 2024, 'eiaCleanFactors'),
    solarCapacityFactor: fig(0.232, 'average output as a share of rated output', 2024, 'eiaCleanFactors'),
    nuclearCapacityFactor: fig(0.908, 'average output as a share of rated output', 2024, 'eiaCleanFactors'),
    coalCapacityFactor: fig(0.426, 'average output as a share of rated output', 2024, 'eiaFossilFactors'),
    factoryUse: fig(894_476e6, 'kWh per year, all US manufacturing', 2018, 'eiaFactories', 'national', 'Net demand, including power made on site.'),
    factoryWorkers: fig(12_749_000, 'manufacturing employees', 2018, 'blsFactories', 'national', 'Mean of July to October 2018.'),
    /** Electricity per square foot of floor, by what a building is for. */
    educationIntensity: fig(9.1, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Schools, K-12.'),
    collegeIntensity: fig(12.6, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    clinicIntensity: fig(18.9, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    hospitalIntensity: fig(28.8, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    laboratoryIntensity: fig(32.1, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    officeIntensity: fig(12.8, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Government offices.'),
    courthouseIntensity: fig(11.6, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    stationIntensity: fig(12.8, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Fire and police stations.'),
    jailIntensity: fig(17.3, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Public order buildings other than stations and courthouses.'),
    libraryIntensity: fig(15.7, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    cultureIntensity: fig(13.2, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Entertainment and culture.'),
    recreationIntensity: fig(13.0, 'kWh per square foot per year', 2018, 'eiaBuildings'),
    vehicleIntensity: fig(5.1, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Vehicle storage and maintenance.'),
    repairIntensity: fig(6.1, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Vehicle service and repair.'),
    warehouseIntensity: fig(5.9, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Distribution and shipping centers.'),
    convenienceIntensity: fig(50.7, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Convenience stores, with or without gas.'),
    otherIntensity: fig(27.8, 'kWh per square foot per year', 2018, 'eiaBuildings', 'national', 'Buildings that fit no other group.'),
    smallNuclearBuild: fig(8_936, '$ per kW', 2023, 'eiaPlants', 'national', 'Six 80 MW modules: closest to the 280 MW plant in the game.'),
  },

  water: {
    homeUse: fig(82, 'gallons per resident per day', 2015, 'usgsWater'),
    commercialUse: fig(50.1, 'gallons per worker per day', 2012, 'eiaBuildingWater', 'national', 'Buildings over 200,000 square feet only.'),
    buildingUse: fig(20, 'gallons per square foot per year', 2012, 'eiaBuildingWater', 'national', 'Buildings over 200,000 square feet only.'),
    hospitalUse: fig(50, 'gallons per square foot per year', 2012, 'eiaBuildingWater', 'national', 'Published as "almost 50".'),
    publicOrderUse: fig(42, 'gallons per square foot per year', 2012, 'eiaBuildingWater', 'national', 'Includes prisons.'),
    warehouseUse: fig(3.4, 'gallons per square foot per year', 2012, 'eiaBuildingWater'),
    surfaceWaterPower: fig(1_450, 'kWh per million gallons', 2005, 'aceeeSupply', 'national', 'Middle of 1,400-1,500.'),
    groundWaterPower: fig(1_824, 'kWh per million gallons', 2005, 'aceeeSupply'),
    sewagePower: fig(1_200, 'kWh per million gallons', 2009, 'aceeeWater', 'national', 'All plants. Measured in 1996.'),
    activatedSludgePower: fig(1_850, 'kWh per million gallons', 2009, 'aceeeWater', 'national', 'Middle of 1,300-2,400.'),
    homeWaterBill: fig(44.77, '$ per month for 6,200 gallons', 2023, 'waterTariffs'),
    homeSewerBill: fig(50.17, '$ per month for 6,200 gallons', 2023, 'waterTariffs'),
    sewageOperating: fig(2_500, '$ per million gallons', 2013, 'nacwaSurvey', 'national', 'Published as "nearly $2,500". Operation and maintenance.'),
    tankBuild: fig(12.5e6, '$', 2026, 'brokenArrowTank', 'project', 'Broken Arrow, Oklahoma.'),
    tankSize: fig(2.5, 'million gallons', 2026, 'brokenArrowTank', 'project'),
    treatmentPlantBuild: fig(50e6, '$', 2025, 'seymourWater', 'project', 'Seymour, Indiana.'),
    treatmentPlantCapacity: fig(4.5, 'million gallons per day', 2025, 'seymourWater', 'project'),
    /** Large-plant branch of EPA's curve: cost = perMgd x capacity + base, for 0.6 to 5 million gallons per day. */
    sewagePlantPerMgd: fig(5_062_323, '$ per million gallons per day', 2022, 'epaWastewater', 'national', 'Secondary mechanical treatment.'),
    sewagePlantBase: fig(8_081_189, '$', 2022, 'epaWastewater'),
    /** cost = perMgd x capacity + base, up to 10 million gallons per day. */
    sewagePumpPerMgd: fig(423_184, '$ per million gallons per day', 2022, 'epaWastewater'),
    sewagePumpBase: fig(499_364, '$', 2022, 'epaWastewater'),
  },

  waste: {
    generated: fig(4.9, 'pounds per resident per day', 2018, 'epaWaste', 'national', 'All municipal waste, before recycling.'),
    tipFee: fig(58.4, '$ per US ton', 2022, 'erefTipFees', 'national', 'Landfill gate fee, without collection.'),
  },

  /** Construction cost by what a building is for. */
  buildings: {
    officeBuild: fig(591, '$ per square foot', 2024, 'cummingCosts', 'national', 'Government administration. The article is undated; 2024 is assumed.'),
    policeBuild: fig(580, '$ per square foot', 2024, 'cummingCosts', 'national', 'Police stations. Undated, as above.'),
    cultureBuild: fig(892, '$ per square foot', 2024, 'cummingCosts', 'national', 'Performing arts centers and museums. Undated, as above.'),
    clinicBuild: fig(619, '$ per square foot', 2024, 'cummingCosts', 'national', 'Specialty clinics. Undated, as above.'),
    hospitalBuild: fig(779, '$ per square foot', 2024, 'cummingHospital', 'national', 'Acute care. Undated. Another guide gives $430-470.'),
    libraryBuild: fig(808, '$ per square foot', 2024, 'ulcLibraries', 'national', 'Mean of 29 new branches.'),
    yearlyUpkeep: fig(0.02, 'share of replacement cost per year', 1990, 'nrcUpkeep', 'opinion', 'Low end of the 2-4% guideline for maintenance and repair of public buildings.'),
  },

  roads: {
    streetBuild: fig(4.0e6, '$ per mile', 2025, 'ardot', 'state', 'Urban 2-lane collector on a new route, without bridges.'),
    avenueBuild: fig(11.1e6, '$ per mile', 2025, 'ardot', 'state', 'Urban 4-lane divided arterial.'),
    highwayBuild: fig(16.4e6, '$ per mile', 2025, 'ardot', 'state', 'Urban 4-lane freeway.'),
    resurfacing: fig(170_000, '$ per lane-mile', 2025, 'ardot', 'state', 'Asphalt overlay, without milling.'),
    roundaboutBuild: fig(80, '$ per square foot of its diameter circle', 2025, 'ardot', 'state'),
    bridgeBuild: fig(340, '$ per square foot of deck', 2025, 'ardot', 'state'),
    signals: fig(490_000, '$ per intersection', 2025, 'ardot', 'state'),
  },

  transport: {
    railTrackBuild: fig(4.0e6, '$ per mile', 2020, 'freightWaves', 'opinion', 'Midpoint of $3.5-4.5M for single track, excluding land.'),
    dieselBus: fig(591_000, '$ per bus', 2023, 'enoBuses', 'national', 'Median contract price, 2015-2025.'),
    electricBus: fig(1_074_000, '$ per bus', 2023, 'enoBuses', 'national', 'Median contract price, 2015-2025.'),
    airportTerminalBuild: fig(79e6, '$', 2025, 'mckinneyAirport', 'project', 'McKinney, Texas: 4 gates, 46,000 sq ft, on an existing airfield.'),
    airportTerminalPassengers: fig(200_000, 'passengers in its first year', 2025, 'mckinneyAirport', 'project', 'Forecast.'),
  },

  education: {
    elementaryEnrollment: fig(456, 'students per school', 2020, 'ncesSize'),
    highEnrollment: fig(693, 'students per school', 2020, 'ncesSize', 'national', 'All secondary and high schools; 820 for regular schools only.'),
    elementaryBuild: fig(154_187_997 / 3, '$ per school', 2025, 'ncSchools', 'state', 'Mean of 3 schools. Excludes land, furniture and design.'),
    highBuild: fig(210_974_120 / 2, '$ per school', 2025, 'ncSchools', 'state', 'Mean of 2 schools. Excludes land, furniture and design.'),
    spendingPerStudent: fig(16_560, '$ per student per year', 2023, 'ncesSpending', 'national', 'Current spending, 2022-23, by fall enrollment.'),
    lowerEnrollment: fig(34.1e6, 'public students, pre-K to grade 8', 2022, 'ncesEnrollment'),
    upperEnrollment: fig(15.5e6, 'public students, grades 9 to 12', 2022, 'ncesEnrollment'),
    libraries: fig(16_589, 'central and branch libraries', 2018, 'imlsLibraries'),
    libraryArea: fig(12_677.8, 'square feet per library', 2018, 'imlsLibraries'),
    librarySpending: fig(40.75, '$ per resident per year', 2018, 'imlsLibraries'),
  },

  safety: {
    policeSpending: fig(135e9, '$ per year, state and local', 2021, 'tpcPolice'),
    policeAgencies: fig(17_541, 'state and local law enforcement agencies', 2018, 'bjsPolice'),
    policeOfficers: fig(2.41, 'full-time sworn officers per 1,000 residents', 2018, 'bjsPolice'),
    usJailBeds: fig(915_800, 'jail beds', 2023, 'bjsJails'),
    policeHqBuild: fig(50e6, '$', 2025, 'lynchburgPolice', 'project', 'Lynchburg, Virginia: 96,000 sq ft.'),
    jailBuild: fig(84.5e6, '$', 2025, 'penobscotJail', 'project', 'Penobscot County, Maine: top of a $72.7-84.5M estimate.'),
    jailBeds: fig(258, 'beds', 2025, 'penobscotJail', 'project'),
    fireSpending: fig(80.496e9, '$ per year, state and local', 2024, 'fredFire'),
    fireStations: fig(51_362, 'stations', 2020, 'usfaStations', 'national', 'Registered departments only, so a slight undercount. Includes volunteer stations.'),
    fireStationBuild: fig(9.72e6, '$', 2025, 'schertzFire', 'project', 'Schertz, Texas, guaranteed maximum price. Other 2025 approvals ran from $7.3M to $19M.'),
  },

  health: {
    hospitals: fig(5_121, 'community hospitals', 2024, 'ahaHospitals'),
    clinicPatients: fig(32.4e6, 'patients per year at federally funded health centers', 2024, 'hrsaClinics'),
    clinicSites: fig(16_200, 'health center sites', 2024, 'hrsaClinics'),
    hospitalDay: fig(3_297.26, '$ per adjusted inpatient day', 2024, 'kffDay'),
  },

  leisure: {
    residentsPerPark: fig(2_437, 'residents per park', 2025, 'nrpaParks', 'national', 'Typical agency, surveyed 2023-2025.'),
    parkSpending: fig(133, '$ per resident per year', 2025, 'tplParks', 'national', 'Average of large cities.'),
    stadiumBuild: fig(117e6, '$', 2023, 'kcStadium', 'project', 'Kansas City women\'s soccer stadium.'),
    stadiumSeats: fig(11_500, 'seats', 2023, 'kcStadium', 'project'),
  },

  homes: {
    houseBuild: fig(428_215, '$ per house', 2024, 'nahbHome', 'national', 'Construction only, without land or the builder\'s margin.'),
    houseArea: fig(2_647, 'square feet', 2024, 'nahbHome'),
  },
} as const satisfies Record<string, Record<string, RealFigure>>;

/** CPI-U annual averages (1982-84 = 100). */
const CPI: Record<RealYear, number> = {
  2013: 232.957,
  2015: 237.017,
  2018: 251.107,
  2019: 255.657,
  2020: 258.811,
  2021: 270.97,
  2022: 292.655,
  2023: 304.702,
  2024: 313.689,
  // October 2025 was never published, so this is the mean of the other 11 months.
  2025: 321.943,
  // The year is not over: 2026 dollars are left as they are rather than guessed at.
  2026: 321.943,
};

/** A dollar figure restated in 2025 dollars, by general inflation (construction has risen faster). */
export function dollars2025(figure: RealFigure): number {
  if (!figure.unit.startsWith('$')) throw new Error(`Not a dollar figure: ${figure.unit}`);
  const index = (CPI as Partial<Record<number, number>>)[figure.year];
  if (index === undefined) throw new Error(`No price index for ${figure.year}`);
  return figure.value * (CPI[2025] / index);
}

export const METRES_PER_MILE = 1609.344;
export const M3_PER_GALLON = 0.003785411784;
export const KG_PER_POUND = 0.45359237;
/** One tick is one game hour, so a real hourly rate is a per-tick rate. */
export const HOURS_PER_YEAR = 8760;
/** Ground length of a map cell for costs. Drawing and terrain use scales of their own. */
export const COST_METRES_PER_CELL = 10;

/** Cost of one cell of something priced by the mile. */
export const perCell = (perMile: number): number => perMile * COST_METRES_PER_CELL / METRES_PER_MILE;

/** Level yearly payment that pays off a loan, interest included. */
export function annualDebtService(principal: number, rate: number, years: number): number {
  if (rate === 0) return principal / years;
  return principal * rate / (1 - (1 + rate) ** -years);
}

const { people, income, finance, power, water, waste, roads, education, safety, health, homes } = REAL_WORLD;

/** US residents, from the hospital bed count and rate (the Census site blocks automated reading). */
const residents2020 = people.hospitalBeds2020.value / people.hospitalBedsPer1000In2020.value * 1000;
const residents2021 = people.hospitalBeds2021.value / people.hospitalBedsPer1000In2021.value * 1000;
const residents2024 = people.hospitalBeds2024.value / people.hospitalBedsPer1000In2024.value * 1000;

/** Figures worked out from the ones above. Money is in 2025 dollars. */
export const REAL_DERIVED = {
  residents2020,
  residents2021,
  residents2024,
  /** $ per year for a median full-time worker. */
  annualEarnings: income.medianWeeklyEarnings.value * 52,
  /** $ per resident per year that local governments raise themselves: taxes, fees and charges. */
  localOwnRevenuePerResident: dollars2025(finance.localGeneralRevenue) * (1 - finance.localTransferShare.value) / residents2021,
  /** $ per resident per year that reaches local governments from state and federal budgets. */
  localTransfersPerResident: dollars2025(finance.localGeneralRevenue) * finance.localTransferShare.value / residents2021,
  policeSpendingPerResident: dollars2025(safety.policeSpending) / residents2021,
  fireSpendingPerResident: dollars2025(safety.fireSpending) / residents2024,
  residentsPerFireStation: residents2020 / safety.fireStations.value,
  jailBuildPerBed: dollars2025(safety.jailBuild) / safety.jailBeds.value,
  /** Average draw at home, in kW. Peak demand is higher. */
  homePowerKwPerResident: power.homeMonthlyUse.value * 12 / HOURS_PER_YEAR / people.householdSize.value,
  /** Average draw per commercial job, in kW. */
  workPowerKwPerJob: power.commercialUsePerWorker.value / HOURS_PER_YEAR,
  /** Average draw per factory job, in kW. */
  factoryPowerKwPerJob: power.factoryUse.value / HOURS_PER_YEAR / power.factoryWorkers.value,
  workWaterM3PerJobDay: water.commercialUse.value * M3_PER_GALLON,
  /** The resident count is from 2020, against 2018 counts of agencies and libraries. */
  residentsPerPoliceAgency: residents2020 / safety.policeAgencies.value,
  residentsPerLibrary: residents2020 / education.libraries.value,
  residentsPerJailBed: residents2024 / safety.usJailBeds.value,
  residentsPerHospital: residents2024 / health.hospitals.value,
  patientsPerClinic: health.clinicPatients.value / health.clinicSites.value,
  /** Residents whose children fill one average school. The resident count is from 2021, against 2022 enrollment. */
  residentsPerElementary: education.elementaryEnrollment.value * residents2021 / education.lowerEnrollment.value,
  residentsPerHighSchool: education.highEnrollment.value * residents2021 / education.upperEnrollment.value,
  homeWaterM3PerResidentDay: water.homeUse.value * M3_PER_GALLON,
  wasteKgPerResidentDay: waste.generated.value * KG_PER_POUND,
  waterPlantBuildPerMgd: dollars2025(water.treatmentPlantBuild) / water.treatmentPlantCapacity.value,
  streetBuildPerCell: perCell(dollars2025(roads.streetBuild)),
  avenueBuildPerCell: perCell(dollars2025(roads.avenueBuild)),
  highwayBuildPerCell: perCell(dollars2025(roads.highwayBuild)),
  elementaryOperating: dollars2025(education.spendingPerStudent) * education.elementaryEnrollment.value,
  highOperating: dollars2025(education.spendingPerStudent) * education.highEnrollment.value,
  localDebtPerResident: dollars2025(finance.stateAndLocalDebt) * finance.localDebtShare.value / residents2020,
  /** Students per resident, from 2022 enrollment and the 2021 resident count. */
  youngerStudentsPerResident: education.lowerEnrollment.value / residents2021,
  olderStudentsPerResident: education.upperEnrollment.value / residents2021,
  /** $ per m³ a home pays, fixed charges included. */
  waterPricePerM3: dollars2025(water.homeWaterBill) / (6_200 * M3_PER_GALLON),
  sewerPricePerM3: dollars2025(water.homeSewerBill) / (6_200 * M3_PER_GALLON),
  sewageOperatingPerM3: dollars2025(water.sewageOperating) / (1e6 * M3_PER_GALLON),
  tankBuildPerMillionGallons: dollars2025(water.tankBuild) / water.tankSize.value,
  /** Electricity each kind of user buys, in kWh per year. */
  homeKwhPerResident: power.homeMonthlyUse.value * 12 / people.householdSize.value,
  factoryKwhPerJob: power.factoryUse.value / power.factoryWorkers.value,
  houseBuildPerSqFt: dollars2025(homes.houseBuild) / homes.houseArea.value,
} as const;

/** Needed for the conversion, but no trustworthy figure was found. Fill these in, or mark the game value as an estimate (see CAPACITY_ESTIMATES). */
export const REAL_WORLD_GAPS: readonly string[] = [
  'Age structure: shares under 18 and over 65',
  'Local spending outside the departments listed here: administration, welfare, pensions, interest',
  'Power: substations, distribution lines, peak-to-average demand, small diesel plants',
  'Water: wells, pump stations, mains per mile, plant operating cost, industrial use per job',
  'Sewage and waste: sewer pipe per mile, truck price, daily load and crew',
  'Roads: dirt roads, yearly upkeep per mile besides resurfacing, parking, garages, gas stations',
  'Rail: electrification, level crossings, depots, freight yards, track upkeep',
  'Transit: bus cost per service hour, depots, taxi stands, ferries',
  'Safety: how many residents one police station covers, academies, helicopters, vehicle prices',
  'Health: hospital build cost (published guides disagree), research centers, cemeteries',
  'Education: school and university build cost per square foot',
  'Culture and tourism: landmarks, amusement parks',
  'Waterfront and air: docks, marinas, ports, harbors, runways',
  'Zones: what a city spends to open up a lot, floor area per resident and per industrial job',
];
