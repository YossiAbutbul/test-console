import { cwDebugModule } from './cwDebug/module'
import { lteCwModule } from './lteCw/module'
import { lteModulatedModule } from './lteModulated/module'
import { bleCwModule } from './bleCw/module'
import { bleModulatedModule } from './bleModulated/module'
import { powerModule } from './power/module'
import { powerSweepModule } from './powerSweep/module'
import { supplyCwModule } from './supplyCw/module'
import { bleSupplyCwModule, lteSupplyCwModule } from './supplyCw/radioModules'
import { freqAccuracyModule } from './freqAccuracy/module'
import { lteFreqAccuracyModule } from './freqAccuracy/lteModule'
import { modulatedModule } from './modulated/module'
import { loraObwModule } from './loraObw/module'
import { bleObwModule, lteObwModule } from './radioObw/modules'
import { loadPullModule } from './loadPull/module'
import { lteLoadPullModule } from './loadPull/lteModule'
import { tromboneModule } from './trombone/module'
import { switchModule } from './switch/module'
import { networkAnalyzerModule } from './networkAnalyzer/module'
import { powerMeterModule } from './powerMeter/module'
import { signalGeneratorModule } from './signalGenerator/module'
import { dcAnalyzerModule } from './dcAnalyzer/module'
import { spectrumModule } from './spectrum/module'
import { reportsModule } from './reports/module'
import { compareModule } from './reports/compareModule'
import { fullRunModule } from './fullRun/module'
import type { TestModule } from './types'

export const testRegistry: TestModule[] = [
  powerModule,
  modulatedModule,
  loraObwModule,
  cwDebugModule,
  freqAccuracyModule,
  lteCwModule,
  lteModulatedModule,
  lteObwModule,
  lteFreqAccuracyModule,
  lteLoadPullModule,
  bleCwModule,
  bleModulatedModule,
  bleObwModule,
  powerSweepModule,
  supplyCwModule,
  lteSupplyCwModule,
  bleSupplyCwModule,
  loadPullModule,
  tromboneModule,
  switchModule,
  networkAnalyzerModule,
  powerMeterModule,
  signalGeneratorModule,
  dcAnalyzerModule,
  spectrumModule,
  fullRunModule,
  reportsModule,
  compareModule,
]
