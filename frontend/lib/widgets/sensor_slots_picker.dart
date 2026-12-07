import 'package:flutter/material.dart';

class SensorSlotsHelper {
  static List<Map<String, dynamic>> defaultEightSlots([dynamic existingSlots]) {
    final Map<int, Map<String, dynamic>> bySlot = {};
    if (existingSlots is List) {
      for (final item in existingSlots) {
        if (item is Map) {
          final num? slotNum = item['slotNumber'] as num?;
          if (slotNum != null && slotNum >= 1 && slotNum <= 8) {
            bySlot[slotNum.toInt()] = Map<String, dynamic>.from(item);
          }
        }
      }
    }
    return List.generate(8, (idx) {
      final slot = idx + 1;
      final existing = bySlot[slot];
      final connected = existing?['connected'] == true;
      return {
        'slotNumber': slot,
        'connected': connected,
        'sensorType': connected ? (existing?['sensorType'] ?? 'Ultrasonic') : 'None',
        'tankName': (existing?['tankName'] ?? 'Tank $slot').toString(),
        'capacityLiters': existing?['capacityLiters'] ?? 10000,
      };
    });
  }

  static List<Map<String, dynamic>> buildPayload(
    List<Map<String, dynamic>> slots, [
    List<TextEditingController>? tankNameCtrls,
  ]) {
    return List.generate(8, (i) {
      final s = slots[i];
      final type = s['sensorType']?.toString() ?? 'None';
      final conn = s['connected'] == true && type != 'None';
      final customName = tankNameCtrls != null && i < tankNameCtrls.length
          ? tankNameCtrls[i].text.trim()
          : '';
      return {
        'slotNumber': i + 1,
        'connected': conn,
        'sensorType': conn ? type : null,
        'tankName': customName.isNotEmpty
            ? customName
            : (s['tankName']?.toString().isNotEmpty == true
                ? s['tankName'].toString()
                : 'Tank ${i + 1}'),
        'capacityLiters': s['capacityLiters'] ?? 10000,
      };
    });
  }
}

class SensorSlotsPicker extends StatelessWidget {
  final List<Map<String, dynamic>> slots;
  final VoidCallback onChanged;

  const SensorSlotsPicker({
    super.key,
    required this.slots,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          '8-Channel Sensor Configuration (Only enabled sensors appear on Tank Dashboard)',
          style: TextStyle(fontWeight: FontWeight.w600, fontSize: 13),
        ),
        const SizedBox(height: 10),
        LayoutBuilder(
          builder: (ctx, constraints) {
            final cols = constraints.maxWidth > 540 ? 4 : 2;
            return GridView.builder(
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
                crossAxisCount: cols,
                mainAxisSpacing: 10,
                crossAxisSpacing: 10,
                childAspectRatio: 1.75,
              ),
              itemCount: 8,
              itemBuilder: (ctx, i) {
                final slot = slots[i];
                final currentType = (slot['sensorType'] ?? 'None').toString();
                final isConn =
                    slot['connected'] == true && currentType != 'None';

                return Container(
                  padding: const EdgeInsets.fromLTRB(10, 6, 8, 8),
                  decoration: BoxDecoration(
                    borderRadius: BorderRadius.circular(10),
                    border: Border.all(
                      color: isConn
                          ? const Color(0xFF0284C7)
                          : Theme.of(context).dividerColor,
                      width: isConn ? 1.5 : 1,
                    ),
                    color: isConn
                        ? const Color(0xFF0284C7).withValues(alpha: 0.05)
                        : null,
                  ),
                  child: Column(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'S${i + 1}',
                            style: TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 13,
                              color: isConn ? const Color(0xFF0284C7) : null,
                            ),
                          ),
                          SizedBox(
                            width: 22,
                            height: 22,
                            child: Checkbox(
                              value: isConn,
                              materialTapTargetSize:
                                  MaterialTapTargetSize.shrinkWrap,
                              onChanged: (v) {
                                final checked = v ?? false;
                                slot['connected'] = checked;
                                if (checked &&
                                    (slot['sensorType'] == null ||
                                        slot['sensorType'] == 'None')) {
                                  slot['sensorType'] = 'Ultrasonic';
                                } else if (!checked) {
                                  slot['sensorType'] = 'None';
                                }
                                onChanged();
                              },
                            ),
                          ),
                        ],
                      ),
                      DropdownButtonFormField<String>(
                        initialValue: currentType,
                        isDense: true,
                        isExpanded: true,
                        decoration: const InputDecoration(
                          isDense: true,
                          contentPadding: EdgeInsets.symmetric(
                              horizontal: 8, vertical: 6),
                        ),
                        items: const [
                          DropdownMenuItem(value: 'None', child: Text('None')),
                          DropdownMenuItem(
                              value: 'Ultrasonic', child: Text('Ultrasonic')),
                          DropdownMenuItem(
                              value: 'Hydrostatic', child: Text('Hydrostatic')),
                          DropdownMenuItem(
                              value: 'Float', child: Text('Float')),
                        ],
                        onChanged: (v) {
                          final val = v ?? 'None';
                          slot['sensorType'] = val;
                          slot['connected'] = val != 'None';
                          onChanged();
                        },
                      ),
                    ],
                  ),
                );
              },
            );
          },
        ),
      ],
    );
  }
}
